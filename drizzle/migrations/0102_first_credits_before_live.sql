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
    v_owes := v_has and v_product.paid_at is null;
    if v_owes and (v_product.state <> 'ready' or v_product.url is null or v_product.price_usd is null or v_product.price_usd not in ('199.99','499.99','999.99','1999.99')) then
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
    insert into public.quarter_invoices (partner_id, kind, number, ref, description, amount_usd, billed_to)
      values (p_partner, 'launch', 'QTR-' || to_char(v_now, 'YYYY') || '-' || lpad(nextval('public.quarter_invoice_seq')::text, 5, '0'),
              'product:' || v_product.id::text, 'Product launch', v_product.price_usd::numeric,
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
    if p_amount is null or p_amount <> trunc(p_amount) or p_amount < 20 or p_amount > 500 then return jsonb_build_object('status','invalid_amount'); end if;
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
$function$;
