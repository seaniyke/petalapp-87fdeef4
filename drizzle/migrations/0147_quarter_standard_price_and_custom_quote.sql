alter table public.rails_partners add column if not exists launch_scope text[];
alter table public.rails_partners add column if not exists custom_app_paid_at timestamptz;
comment on column public.rails_partners.launch_scope is 'The added services (cards, dollars, crypto, rewards) the launch payment covered. Null: went live before services were priced, so nothing is owed for any.';
comment on column public.rails_partners.custom_app_paid_at is 'When the quote for a custom app was paid. A custom app is built only after this.';
alter table public.quarter_invoices add column if not exists scope text[];
alter table public.quarter_invoices drop constraint quarter_invoices_kind_check;
alter table public.quarter_invoices add constraint quarter_invoices_kind_check check (kind in ('launch','domain','credit','name','upgrade','custom'));

-- The added services a business has switched on. Nothing saved for its parts means every part is on.
create or replace function public.quarter_modules_on(p_partner uuid) returns text[]
language sql stable security definer set search_path to 'public' as $fn$
  select coalesce(array_agg(m order by m), '{}'::text[]) from (
    select x as m from public.rails_partners p, unnest(array['cards','crypto','dollars']) x
      where p.id = p_partner and (p.parts is null or x = any(p.parts))
    union
    select 'rewards' from public.rails_reward_programs r where r.partner_id = p_partner and r.enabled
  ) s;
$fn$;

-- Dollars one added service puts on the launch price; nothing when the product's kind already includes it.
create or replace function public.quarter_module_usd(p_type text, p_module text) returns numeric
language sql immutable set search_path to 'public' as $fn$
  select case
    when p_module = 'crypto' and p_type in ('crypto','remittance') then 0
    when p_module in ('cards','dollars','crypto') then 150
    when p_module = 'rewards' then 50
    else 0 end::numeric;
$fn$;

-- The launch price: 199.99 for the standard app of one kind of product, plus each added service, 699.99 with all.
create or replace function public.quarter_standard_price(p_type text, p_scope text[]) returns numeric
language sql immutable set search_path to 'public' as $fn$
  select 199.99 + coalesce((select sum(public.quarter_module_usd(p_type, m)) from (select distinct x as m from unnest(coalesce(p_scope, '{}'::text[])) x) d), 0);
$fn$;

-- The parts of an app kept within what was paid for. All three on is stored as null, as everywhere else.
create or replace function public.quarter_parts_within(p_parts text[], p_scope text[]) returns text[]
language sql immutable set search_path to 'public' as $fn$
  select case when count(*) = 3 then null else coalesce(array_agg(x order by x), '{}'::text[]) end
  from unnest(array['cards','crypto','dollars']) x
  where x = any(coalesce(p_scope, '{}'::text[])) and (p_parts is null or x = any(p_parts));
$fn$;

-- Opens the invoice for services added after going live, or for a custom app. One invoice for the same thing.
create or replace function public.quarter_open_scope_invoice(p_partner uuid, p_kind text, p_modules text[] default null, p_amount numeric default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $fn$
declare
  v_partner public.rails_partners%rowtype;
  v_inv public.quarter_invoices%rowtype;
  v_answers jsonb;
  v_mods text[];
  v_ref text; v_amount numeric; v_desc text;
  v_now timestamptz := now();
begin
  if p_kind is null or p_kind not in ('upgrade','custom') then return jsonb_build_object('status','invalid'); end if;
  select * into v_partner from public.rails_partners where id = p_partner for update;
  if not found then return jsonb_build_object('status','not_found'); end if;
  if v_partner.status = 'suspended' then return jsonb_build_object('status','off'); end if;
  if p_kind = 'upgrade' then
    if v_partner.status <> 'active' or v_partner.launch_scope is null then return jsonb_build_object('status','not_needed'); end if;
    select array_agg(m order by m) into v_mods from (
      select distinct x as m from unnest(coalesce(p_modules, '{}'::text[])) x
        where x in ('cards','dollars','crypto','rewards') and not (x = any(v_partner.launch_scope)) and public.quarter_module_usd(v_partner.product_type, x) > 0
    ) d;
    if v_mods is null then return jsonb_build_object('status','already'); end if;
    select sum(public.quarter_module_usd(v_partner.product_type, m)) into v_amount from unnest(v_mods) m;
    v_ref := 'upgrade:' || p_partner::text || ':' || array_to_string(v_mods, '+');
    v_desc := 'Added services';
    -- One set of added services is asked for at a time: an earlier unpaid ask for a different set is closed.
    update public.quarter_invoices set status = 'void' where partner_id = p_partner and kind = 'upgrade' and status = 'open' and ref <> v_ref;
  else
    if v_partner.status not in ('testing','active') then return jsonb_build_object('status','not_found'); end if;
    if v_partner.custom_app_paid_at is not null then return jsonb_build_object('status','already'); end if;
    if coalesce(v_partner.start_path, '') <> 'build' and not exists (select 1 from public.quarter_products where partner_id = p_partner) then
      return jsonb_build_object('status','not_build');
    end if;
    if p_amount is null or p_amount < 299.99 or p_amount > 2999.99 or (p_amount * 100) % 1000 <> 999 then return jsonb_build_object('status','invalid_amount'); end if;
    v_ref := 'custom:' || p_partner::text; v_amount := p_amount; v_desc := 'Custom app';
  end if;
  select answers into v_answers from public.quarter_applications where partner_id = p_partner;
  insert into public.quarter_invoices (partner_id, kind, number, ref, description, amount_usd, scope, billed_to)
    values (p_partner, p_kind, 'QTR-' || to_char(v_now, 'YYYY') || '-' || lpad(nextval('public.quarter_invoice_seq')::text, 5, '0'), v_ref, v_desc, v_amount, v_mods,
            jsonb_build_object('name', coalesce(nullif(v_answers->>'legal_name', ''), v_partner.name),
                               'address_line', v_answers->>'address_line', 'city', v_answers->>'city', 'state', v_answers->>'state'))
    on conflict (ref) do update set status = case when public.quarter_invoices.status = 'void' then 'open' else public.quarter_invoices.status end,
                                    amount_usd = case when public.quarter_invoices.status = 'void' then excluded.amount_usd else public.quarter_invoices.amount_usd end
    returning * into v_inv;
  if v_inv.status = 'paid' then return jsonb_build_object('status','already'); end if;
  return jsonb_build_object('status','open','invoice_id', v_inv.id, 'amount', v_inv.amount_usd);
end;
$fn$;
revoke all on function public.quarter_open_scope_invoice(uuid, text, text[], numeric) from public, anon, authenticated;
grant execute on function public.quarter_open_scope_invoice(uuid, text, text[], numeric) to service_role;
revoke all on function public.quarter_modules_on(uuid) from public, anon, authenticated;
grant execute on function public.quarter_modules_on(uuid) to service_role;
revoke all on function public.quarter_parts_within(text[], text[]) from public, anon, authenticated;
grant execute on function public.quarter_parts_within(text[], text[]) to service_role;

CREATE OR REPLACE FUNCTION public.quarter_open_invoice(p_partner uuid, p_kind text, p_amount numeric DEFAULT NULL::numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_partner public.rails_partners%rowtype;
  v_product public.quarter_products%rowtype;
  v_inv public.quarter_invoices%rowtype;
  v_has boolean;
  v_answers jsonb;
  v_ref text;
  v_amount numeric;
  v_desc text;
  v_scope text[];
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
    if p_amount is null or p_amount <> trunc(p_amount) or p_amount < 20 or p_amount > 5000 then return jsonb_build_object('status','invalid_amount'); end if;
    -- A credit invoice nobody paid is closed after a day, so the list holds only real ones.
    update public.quarter_invoices set status = 'void' where partner_id = p_partner and kind = 'credit' and status = 'open' and ref not like 'golive:%' and issued_at < v_now - interval '1 day';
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
       or not public.quarter_product_price_ok(v_product.price_usd) then return jsonb_build_object('status','not_ready'); end if;
    if v_product.paid_at is not null or v_partner.launch_paid_at is not null then return jsonb_build_object('status','already'); end if;
    -- A business still in test mode gets its invoice from Quarter's approval, never by asking for one.
    if v_partner.status <> 'active' then return jsonb_build_object('status','apply_first'); end if;
    v_scope := public.quarter_modules_on(p_partner);
    v_ref := 'product:' || v_product.id::text; v_amount := public.quarter_standard_price(v_partner.product_type, v_scope); v_desc := 'Product launch';
  end if;

  select answers into v_answers from public.quarter_applications where partner_id = p_partner;
  insert into public.quarter_invoices (partner_id, kind, number, ref, description, amount_usd, scope, billed_to)
    values (p_partner, p_kind, 'QTR-' || to_char(v_now, 'YYYY') || '-' || lpad(nextval('public.quarter_invoice_seq')::text, 5, '0'), v_ref, v_desc, v_amount, v_scope,
            jsonb_build_object('name', coalesce(nullif(v_answers->>'legal_name', ''), v_partner.name),
                               'address_line', v_answers->>'address_line', 'city', v_answers->>'city', 'state', v_answers->>'state'))
    on conflict (ref) do update set status = case when public.quarter_invoices.status = 'void' then 'open' else public.quarter_invoices.status end
    returning * into v_inv;
  if v_inv.status = 'paid' then return jsonb_build_object('status','already'); end if;
  return jsonb_build_object('status','open','invoice_id', v_inv.id);
end;
$function$;

CREATE OR REPLACE FUNCTION public.quarter_sign_agreement(p_partner uuid, p_user uuid, p_version text, p_party jsonb, p_signature jsonb, p_body jsonb, p_hash text, p_quarter jsonb, p_email text DEFAULT NULL::text, p_ip text DEFAULT NULL::text, p_agent text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_partner public.rails_partners%rowtype;
  v_app public.quarter_applications%rowtype;
  v_product public.quarter_products%rowtype;
  v_agreement public.quarter_agreements%rowtype;
  v_invoice public.quarter_invoices%rowtype;
  v_has_app boolean;
  v_has boolean := false;
  v_owes boolean := false;
  v_standard boolean := false;
  v_scope text[];
  v_now timestamptz := now();
begin
  if p_user is null or p_party is null or p_signature is null or p_body is null or coalesce(p_hash, '') = '' or coalesce(p_version, '') = '' then
    return jsonb_build_object('status','invalid');
  end if;
  select * into v_partner from public.rails_partners where id = p_partner for update;
  if not found then return jsonb_build_object('status','not_found'); end if;
  if v_partner.status = 'suspended' then return jsonb_build_object('status','off'); end if;
  select * into v_agreement from public.quarter_agreements where partner_id = p_partner;
  if found then return jsonb_build_object('status','already','agreement_id', v_agreement.id, 'number', v_agreement.number); end if;

  select * into v_app from public.quarter_applications where partner_id = p_partner for update;
  v_has_app := found;
  if v_partner.status = 'testing' then
    if not v_has_app or v_app.status <> 'approved' then return jsonb_build_object('status','not_approved'); end if;
    select * into v_product from public.quarter_products where partner_id = p_partner for update;
    v_has := found;
    -- Launch and Build pay the standard price to go live; a business adding Quarter to its own product goes live on its first credits.
    v_standard := v_partner.launch_paid_at is null and (v_has or coalesce(v_partner.start_path, '') in ('launch','build'));
    v_owes := v_standard and (not v_has or v_product.paid_at is null);
    if v_owes and v_has and (v_product.state <> 'ready' or v_product.url is null or v_product.price_usd is null or not public.quarter_product_price_ok(v_product.price_usd)) then
      return jsonb_build_object('status','product_not_ready');
    end if;
  end if;

  insert into public.quarter_agreements (partner_id, number, version, party, signature, body, body_hash, quarter_signer, signed_by, signer_email, ip, user_agent, signed_at)
    values (p_partner, 'QSA-' || to_char(v_now, 'YYYY') || '-' || lpad(nextval('public.quarter_agreement_seq')::text, 5, '0'), left(p_version, 20), p_party, p_signature, p_body,
            left(p_hash, 128), coalesce(p_quarter, '{}'::jsonb), p_user, nullif(left(coalesce(p_email, ''), 200), ''), nullif(left(coalesce(p_ip, ''), 80), ''), nullif(left(coalesce(p_agent, ''), 300), ''), v_now)
    returning * into v_agreement;
  insert into public.quarter_owner_actions (actor_user_id, action, partner_id, detail)
    values (p_user, 'agreement', p_partner, jsonb_build_object('number', v_agreement.number, 'kind', p_party->>'kind'));

  if v_partner.status <> 'testing' then
    return jsonb_build_object('status','signed','agreement_id', v_agreement.id, 'number', v_agreement.number, 'signed_at', v_now);
  end if;

  if v_owes then
    -- The launch price is the standard price for the services switched on as the agreement is signed.
    v_scope := public.quarter_modules_on(p_partner);
    insert into public.quarter_invoices (partner_id, kind, number, ref, description, amount_usd, scope, billed_to)
      values (p_partner, 'launch', 'QTR-' || to_char(v_now, 'YYYY') || '-' || lpad(nextval('public.quarter_invoice_seq')::text, 5, '0'),
              case when v_has then 'product:' || v_product.id::text else 'standard:' || p_partner::text end,
              case when v_has then 'Product launch' else 'App launch' end, public.quarter_standard_price(v_partner.product_type, v_scope), v_scope,
              jsonb_build_object('name', coalesce(nullif(p_party->>'legal_name', ''), v_partner.name),
                                 'address_line', coalesce(nullif(v_app.answers->>'address_line', ''), p_party->>'address'), 'city', v_app.answers->>'city', 'state', v_app.answers->>'state'))
      on conflict (ref) do update set billed_to = excluded.billed_to,
        status = case when public.quarter_invoices.status = 'void' then 'open' else public.quarter_invoices.status end
      returning * into v_invoice;
    return jsonb_build_object('status','invoiced','agreement_id', v_agreement.id, 'number', v_agreement.number, 'signed_at', v_now, 'invoice_id', v_invoice.id);
  end if;

  -- A business goes live once its first credits are paid (owner, 27 Dec 2026): the signature opens that invoice.
  insert into public.quarter_invoices (partner_id, kind, number, ref, description, amount_usd, billed_to)
    values (p_partner, 'credit', 'QTR-' || to_char(v_now, 'YYYY') || '-' || lpad(nextval('public.quarter_invoice_seq')::text, 5, '0'),
            'golive:' || p_partner::text, 'Quarter credits', 20,
            jsonb_build_object('name', coalesce(nullif(p_party->>'legal_name', ''), v_partner.name),
                               'address_line', coalesce(nullif(v_app.answers->>'address_line', ''), p_party->>'address'), 'city', v_app.answers->>'city', 'state', v_app.answers->>'state'))
    on conflict (ref) do update set billed_to = excluded.billed_to,
      status = case when public.quarter_invoices.status = 'void' then 'open' else public.quarter_invoices.status end
    returning * into v_invoice;
  if v_invoice.status <> 'paid' then
    return jsonb_build_object('status','invoiced','agreement_id', v_agreement.id, 'number', v_agreement.number, 'signed_at', v_now, 'invoice_id', v_invoice.id);
  end if;

  update public.rails_partners set status = 'active', revenue_share_pct = coalesce(v_app.share, revenue_share_pct), updated_at = v_now where id = p_partner and status = 'testing';
  insert into public.quarter_owner_actions (actor_user_id, action, partner_id, detail)
    values (coalesce(v_app.decided_by, p_user), 'business_status', p_partner, jsonb_build_object('from', 'testing', 'to', 'active', 'by', 'agreement'));
  return jsonb_build_object('status','live','agreement_id', v_agreement.id, 'number', v_agreement.number, 'signed_at', v_now);
end;
$function$;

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
    -- What was paid for is what goes live: a service switched on after the invoice was made is switched off again.
    update public.rails_partners set launch_paid_at = coalesce(launch_paid_at, v_now),
        launch_scope = coalesce(v_inv.scope, launch_scope),
        parts = case when v_inv.scope is null then parts else public.quarter_parts_within(parts, v_inv.scope) end,
        updated_at = v_now
      where id = t.partner_id;
    if v_inv.scope is not null and not ('rewards' = any(v_inv.scope)) then
      update public.rails_reward_programs set enabled = false,
          cashback = jsonb_set(coalesce(cashback, '{}'::jsonb), '{on}', 'false'::jsonb),
          referral = jsonb_set(coalesce(referral, '{}'::jsonb), '{on}', 'false'::jsonb), updated_at = v_now
        where partner_id = t.partner_id and enabled;
    end if;
    select * into v_app from public.quarter_applications where partner_id = t.partner_id;
    if found and v_app.status = 'approved' then
      update public.rails_partners set status = 'active', revenue_share_pct = coalesce(v_app.share, revenue_share_pct), updated_at = v_now
        where id = t.partner_id and status = 'testing';
      v_live := found;
    end if;
  elsif v_inv.kind = 'upgrade' then
    -- Services added after going live: they are paid for now, and the ones that are parts of the app are switched on.
    update public.rails_partners set
        launch_scope = (select array_agg(distinct x order by x) from unnest(coalesce(launch_scope, '{}'::text[]) || coalesce(v_inv.scope, '{}'::text[])) x),
        parts = case when parts is null then null else public.quarter_parts_within(
                  (select array_agg(distinct x) from unnest(parts || coalesce(v_inv.scope, '{}'::text[])) x), array['cards','crypto','dollars']) end,
        updated_at = v_now
      where id = t.partner_id;
  elsif v_inv.kind = 'custom' then
    -- A custom app is paid for before any of it is built.
    update public.rails_partners set custom_app_paid_at = coalesce(custom_app_paid_at, v_now), updated_at = v_now where id = t.partner_id;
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
