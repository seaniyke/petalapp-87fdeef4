alter table public.quarter_invoices add column kind text not null default 'launch' check (kind in ('launch','domain','credit'));
alter table public.quarter_invoices add column went_live boolean not null default false;
comment on table public.quarter_invoices is 'Quarter''s invoices to a business: a built product''s launch, its own domain name, or credits. One per thing charged (ref), paid only by a bank transfer tied to it. Written only by the server.';
create index quarter_invoices_issued on public.quarter_invoices (issued_at desc, id desc);

-- Opens (or gives back) the invoice for one thing a business buys. Nothing is charged here.
create function public.quarter_open_invoice(p_partner uuid, p_kind text, p_amount numeric default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_partner public.rails_partners%rowtype;
  v_product public.quarter_products%rowtype;
  v_inv public.quarter_invoices%rowtype;
  v_has boolean;
  v_answers jsonb;
  v_ref text;
  v_amount numeric;
  v_desc text;
  v_now timestamptz := now();
begin
  if p_kind is null or p_kind not in ('launch','domain','credit') then return jsonb_build_object('status','invalid'); end if;
  select * into v_partner from public.rails_partners where id = p_partner for update;
  if not found then return jsonb_build_object('status','not_found'); end if;
  if v_partner.status = 'suspended' then return jsonb_build_object('status','off'); end if;
  select * into v_product from public.quarter_products where partner_id = p_partner for update;
  v_has := found;

  if p_kind = 'credit' then
    if v_partner.status <> 'active' then return jsonb_build_object('status','not_live'); end if;
    if p_amount is null or p_amount <> trunc(p_amount) or p_amount < 5 or p_amount > 500 then return jsonb_build_object('status','invalid_amount'); end if;
    -- A credit invoice nobody paid is closed after a day, so the list holds only real ones.
    update public.quarter_invoices set status = 'void' where partner_id = p_partner and kind = 'credit' and status = 'open' and issued_at < v_now - interval '1 day';
    select * into v_inv from public.quarter_invoices
      where partner_id = p_partner and kind = 'credit' and status = 'open' and amount_usd = p_amount and issued_at > v_now - interval '1 hour'
      order by issued_at desc limit 1;
    if found then return jsonb_build_object('status','open','invoice_id', v_inv.id); end if;
    v_ref := 'credit:' || gen_random_uuid()::text; v_amount := p_amount; v_desc := 'Quarter credits';
  elsif p_kind = 'domain' then
    if v_has then return jsonb_build_object('status','built'); end if;
    if v_partner.launch_paid_at is not null then return jsonb_build_object('status','already'); end if;
    if v_partner.status <> 'active' then return jsonb_build_object('status','not_live'); end if;
    v_ref := 'launch:' || p_partner::text; v_amount := 199.99; v_desc := 'Your own domain name';
  else
    if not v_has or v_product.state <> 'ready' or v_product.url is null or v_product.price_usd is null
       or v_product.price_usd not in ('199.99','499.99','999.99','1999.99') then return jsonb_build_object('status','not_ready'); end if;
    if v_product.paid_at is not null then return jsonb_build_object('status','already'); end if;
    -- A business still in test mode gets its invoice from Quarter's approval, never by asking for one.
    if v_partner.status <> 'active' then return jsonb_build_object('status','apply_first'); end if;
    v_ref := 'product:' || v_product.id::text; v_amount := v_product.price_usd::numeric; v_desc := 'Product launch';
  end if;

  select answers into v_answers from public.quarter_applications where partner_id = p_partner;
  insert into public.quarter_invoices (partner_id, kind, number, ref, description, amount_usd, billed_to)
    values (p_partner, p_kind, 'QTR-' || to_char(v_now, 'YYYY') || '-' || lpad(nextval('public.quarter_invoice_seq')::text, 5, '0'), v_ref, v_desc, v_amount,
            jsonb_build_object('name', coalesce(nullif(v_answers->>'legal_name', ''), v_partner.name),
                               'address_line', v_answers->>'address_line', 'city', v_answers->>'city', 'state', v_answers->>'state'))
    on conflict (ref) do update set status = case when public.quarter_invoices.status = 'void' then 'open' else public.quarter_invoices.status end
    returning * into v_inv;
  if v_inv.status = 'paid' then return jsonb_build_object('status','already'); end if;
  return jsonb_build_object('status','open','invoice_id', v_inv.id);
end;
$$;
revoke execute on function public.quarter_open_invoice(uuid, text, numeric) from public, anon, authenticated;
grant execute on function public.quarter_open_invoice(uuid, text, numeric) to service_role;

-- The bank confirmed a transfer. The payment is recorded once, and when it belongs to an invoice that invoice is
-- paid and what it bought happens in the same step: credits added, the domain name unlocked, or the product
-- launched and an approved business switched live.
create or replace function public.confirm_rails_credit_topup(p_topup uuid, p_session text, p_amount numeric, p_paid_at timestamptz)
returns public.rails_credit_topups
language plpgsql security definer set search_path to 'public' as $function$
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
  elsif v_inv.kind = 'launch' then
    update public.quarter_products set paid_at = coalesce(paid_at, v_now) where partner_id = t.partner_id;
    update public.rails_partners set launch_paid_at = coalesce(launch_paid_at, v_now), updated_at = v_now where id = t.partner_id;
    select * into v_app from public.quarter_applications where partner_id = t.partner_id;
    if found and v_app.status = 'approved' then
      update public.rails_partners set status = 'active', revenue_share_pct = coalesce(v_app.share, revenue_share_pct), updated_at = v_now
        where id = t.partner_id and status = 'testing';
      v_live := found;
    end if;
  else
    update public.rails_partners set launch_paid_at = coalesce(launch_paid_at, v_now), updated_at = v_now where id = t.partner_id;
  end if;
  if v_tied then
    update public.quarter_invoices set status = 'paid', paid_at = v_now, went_live = v_live where id = v_inv.id;
  end if;
  return t;
end;
$function$;
revoke all on function public.confirm_rails_credit_topup(uuid, text, numeric, timestamptz) from public, anon, authenticated;
grant execute on function public.confirm_rails_credit_topup(uuid, text, numeric, timestamptz) to service_role;

-- Nothing is paid out of a business's credit any more: these two took a launch or a domain price from it.
drop function if exists public.settle_quarter_invoice(uuid);
drop function if exists public.settle_quarter_launch(uuid, numeric);