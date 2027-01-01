-- A business's chosen domain name, from its go-live application: one it already has (connected once it is live)
-- or one bought through Quarter (invoiced, registered once after payment, then connected). One row per business and name.
create table public.quarter_domain_orders (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null references public.rails_partners(id) on delete cascade,
  hostname text not null check (hostname = lower(hostname) and length(hostname) between 4 and 253),
  way text not null check (way in ('own','buy')),
  state text not null default 'waiting' check (state in ('waiting','invoiced','paid','registering','registered','connected','problem','closed')),
  years integer not null default 1 check (years between 1 and 10),
  price_usd numeric check (price_usd is null or price_usd > 0),
  wholesale_cents integer check (wholesale_cents is null or wholesale_cents > 0),
  invoice_id uuid references public.quarter_invoices(id),
  problem text,
  tries integer not null default 0,
  claimed_at timestamptz,
  registrar_ref text,
  expires_at timestamptz,
  dns_at timestamptz,
  app_dns_at timestamptz,
  told_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (partner_id, hostname)
);
create index quarter_domain_orders_open on public.quarter_domain_orders (state, updated_at) where state not in ('connected','closed');
-- A name is being bought by one business at a time.
create unique index quarter_domain_orders_one_buyer on public.quarter_domain_orders (hostname) where way = 'buy' and state in ('invoiced','paid','registering','registered');
alter table public.quarter_domain_orders enable row level security;
revoke all on public.quarter_domain_orders from public, anon, authenticated;
grant select, insert, update, delete on public.quarter_domain_orders to service_role;

alter table public.quarter_invoices drop constraint quarter_invoices_kind_check;
alter table public.quarter_invoices add constraint quarter_invoices_kind_check check (kind in ('launch','domain','credit','name'));

-- Opens the invoice for a domain name bought through Quarter, at the price the server just read from the seller.
-- Only a live business, only for its own waiting order; asking again returns the same open invoice.
create function public.quarter_open_name_invoice(p_partner uuid, p_order uuid, p_price numeric, p_wholesale integer)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_partner public.rails_partners%rowtype;
  v_order public.quarter_domain_orders%rowtype;
  v_inv public.quarter_invoices%rowtype;
  v_answers jsonb;
  v_now timestamptz := now();
begin
  select * into v_partner from public.rails_partners where id = p_partner for update;
  if not found then return jsonb_build_object('status','not_found'); end if;
  if v_partner.status <> 'active' then return jsonb_build_object('status','not_live'); end if;
  select * into v_order from public.quarter_domain_orders where id = p_order and partner_id = p_partner and way = 'buy' for update;
  if not found then return jsonb_build_object('status','not_found'); end if;
  if v_order.state = 'invoiced' and v_order.invoice_id is not null then
    select * into v_inv from public.quarter_invoices where id = v_order.invoice_id;
    if found and v_inv.status = 'open' then return jsonb_build_object('status','open','invoice_id', v_inv.id); end if;
    if found and v_inv.status = 'paid' then return jsonb_build_object('status','already'); end if;
  end if;
  if v_order.state not in ('waiting','invoiced') then return jsonb_build_object('status','already'); end if;
  if p_price is null or p_price <= 0 or p_price > 500 or p_price <> round(p_price, 2) or p_wholesale is null or p_wholesale <= 0 then return jsonb_build_object('status','invalid_amount'); end if;
  select answers into v_answers from public.quarter_applications where partner_id = p_partner;
  insert into public.quarter_invoices (partner_id, kind, number, ref, description, amount_usd, billed_to)
    values (p_partner, 'name', 'QTR-' || to_char(v_now, 'YYYY') || '-' || lpad(nextval('public.quarter_invoice_seq')::text, 5, '0'), 'name:' || v_order.id::text, v_order.hostname, p_price,
            jsonb_build_object('name', coalesce(nullif(v_answers->>'legal_name', ''), v_partner.name),
                               'address_line', v_answers->>'address_line', 'city', v_answers->>'city', 'state', v_answers->>'state'))
    on conflict (ref) do update set status = case when public.quarter_invoices.status = 'void' then 'open' else public.quarter_invoices.status end,
                                    amount_usd = case when public.quarter_invoices.status = 'void' then excluded.amount_usd else public.quarter_invoices.amount_usd end
    returning * into v_inv;
  if v_inv.status = 'paid' then return jsonb_build_object('status','already'); end if;
  update public.quarter_domain_orders set state = 'invoiced', invoice_id = v_inv.id, price_usd = v_inv.amount_usd,
    wholesale_cents = case when v_inv.amount_usd = p_price then p_wholesale else wholesale_cents end, updated_at = v_now where id = v_order.id;
  return jsonb_build_object('status','open','invoice_id', v_inv.id);
end;
$$;
revoke execute on function public.quarter_open_name_invoice(uuid, uuid, numeric, integer) from public, anon, authenticated;
grant execute on function public.quarter_open_name_invoice(uuid, uuid, numeric, integer) to service_role;

-- The payment step, unchanged except that paying for a domain name marks its order paid and unlocks nothing else.
CREATE OR REPLACE FUNCTION public.confirm_rails_credit_topup(p_topup uuid, p_session text, p_amount numeric, p_paid_at timestamp with time zone)
 RETURNS rails_credit_topups
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  t public.rails_credit_topups;
  v_inv public.quarter_invoices%rowtype;
  v_app public.quarter_applications%rowtype;
  v_tied boolean := false;
  v_live boolean := false;
  v_now timestamptz := now();
begin
  select * into t from public.rails_credit_topups where id = p_topup for update;
  if not found then raise exception 'topup_not_found'; end if;
  -- Already settled: the same payment again changes nothing; a different one is noted for the owner, never applied.
  if t.status in ('paid', 'review') then
    if t.session_id is distinct from p_session and t.review_reason is null then
      update public.rails_credit_topups set review_reason = 'additional_payment', updated_at = now() where id = t.id returning * into t;
    end if;
    return t;
  end if;
  if p_amount is null or p_amount <> t.amount_ngn then
    update public.rails_credit_topups set status = 'review', review_reason = 'amount_mismatch', session_id = p_session, paid_amount = p_amount, paid_at = p_paid_at, updated_at = now()
      where id = t.id returning * into t;
    return t;
  end if;
  if t.invoice_id is not null then
    -- The business first, then its invoice: the same order every other step takes.
    perform 1 from public.rails_partners where id = t.partner_id for update;
    select * into v_inv from public.quarter_invoices where id = t.invoice_id and partner_id = t.partner_id for update;
    v_tied := found;
    -- A second transfer for an invoice that is already paid is held for Quarter to look at, never applied twice.
    if v_tied and v_inv.status = 'paid' then
      update public.rails_credit_topups set status = 'review', review_reason = 'invoice_already_paid', session_id = p_session, paid_amount = p_amount, paid_at = p_paid_at, updated_at = now()
        where id = t.id returning * into t;
      return t;
    end if;
  end if;
  update public.rails_credit_topups set status = 'paid', session_id = p_session, paid_amount = p_amount, paid_at = p_paid_at, updated_at = now()
    where id = t.id returning * into t;

  if not v_tied or v_inv.kind = 'credit' then
    insert into public.rails_partner_credits (partner_id, amount_usd, kind, ref, details)
      values (t.partner_id, t.amount_usd, 'topup', 'topup-' || t.id::text,
              jsonb_build_object('ngn', t.amount_ngn, 'rate', t.rate, 'session', p_session) || case when v_tied then jsonb_build_object('invoice', v_inv.number) else '{}'::jsonb end)
      on conflict (partner_id, ref) do nothing;
    -- The first credits of an approved, signed business are what take it live.
    if v_tied and v_inv.ref like 'golive:%' then
      select * into v_app from public.quarter_applications where partner_id = t.partner_id;
      if found and v_app.status = 'approved' and exists (select 1 from public.quarter_agreements where partner_id = t.partner_id) then
        update public.rails_partners set status = 'active', revenue_share_pct = coalesce(v_app.share, revenue_share_pct), updated_at = v_now
          where id = t.partner_id and status = 'testing';
        v_live := found;
        if v_live and v_app.decided_by is not null then
          insert into public.quarter_owner_actions (actor_user_id, action, partner_id, detail)
            values (v_app.decided_by, 'business_status', t.partner_id, jsonb_build_object('from', 'testing', 'to', 'active', 'by', 'first_credits'));
        end if;
      end if;
    end if;
  elsif v_inv.kind = 'launch' then
    update public.quarter_products set paid_at = coalesce(paid_at, v_now) where partner_id = t.partner_id;
    update public.rails_partners set launch_paid_at = coalesce(launch_paid_at, v_now), updated_at = v_now where id = t.partner_id;
    select * into v_app from public.quarter_applications where partner_id = t.partner_id;
    if found and v_app.status = 'approved' then
      update public.rails_partners set status = 'active', revenue_share_pct = coalesce(v_app.share, revenue_share_pct), updated_at = v_now
        where id = t.partner_id and status = 'testing';
      v_live := found;
    end if;
  elsif v_inv.kind = 'name' then
    -- A domain name bought through Quarter: paying only marks its order paid. It is registered and connected afterwards, once.
    update public.quarter_domain_orders set state = 'paid', updated_at = v_now where invoice_id = v_inv.id and state = 'invoiced';
  else
    update public.rails_partners set launch_paid_at = coalesce(launch_paid_at, v_now), updated_at = v_now where id = t.partner_id;
  end if;
  if v_tied then
    update public.quarter_invoices set status = 'paid', paid_at = v_now, went_live = v_live where id = v_inv.id;
  end if;
  return t;
end;
$function$;
