create sequence public.quarter_agreement_seq start 1001;
revoke all on sequence public.quarter_agreement_seq from public, anon, authenticated;

create table public.quarter_agreements (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null unique references public.rails_partners(id) on delete cascade,
  number text not null unique,
  version text not null,
  party jsonb not null,
  signature jsonb not null,
  body jsonb not null,
  body_hash text not null,
  quarter_signer jsonb not null,
  signed_by uuid not null,
  signer_email text,
  ip text,
  user_agent text,
  signed_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
comment on table public.quarter_agreements is 'The service agreement a business signed on screen: who signed, the signature, the exact words signed and when. One per business. Written only by quarter_sign_agreement.';
create index quarter_agreements_signed on public.quarter_agreements (signed_at desc, id desc);
grant select on public.quarter_agreements to service_role;
alter table public.quarter_agreements enable row level security;
revoke all on public.quarter_agreements from public, anon, authenticated;

alter table public.quarter_owner_actions drop constraint if exists quarter_owner_actions_action_check;
alter table public.quarter_owner_actions add constraint quarter_owner_actions_action_check
  check (action in ('business_status', 'business_share', 'customer_hold', 'customer_release', 'price', 'application', 'agreement'));

-- Quarter's owner decides a waiting application. Approval opens the agreement for signing; it does not switch
-- anything live or invoice anything. That happens when the business signs (quarter_sign_agreement).
create or replace function public.quarter_decide_application(p_actor uuid, p_partner uuid, p_decision text, p_share numeric default null, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_partner public.rails_partners%rowtype;
  v_app public.quarter_applications%rowtype;
  v_product public.quarter_products%rowtype;
  v_now timestamptz := now();
  v_note text := nullif(left(btrim(coalesce(p_note, '')), 600), '');
begin
  if p_decision not in ('approved','changes','declined') then return jsonb_build_object('status','invalid'); end if;
  select * into v_partner from public.rails_partners where id = p_partner for update;
  if not found then return jsonb_build_object('status','not_found'); end if;
  select * into v_app from public.quarter_applications where partner_id = p_partner for update;
  if not found or v_app.status <> 'submitted' then return jsonb_build_object('status','not_waiting'); end if;

  if p_decision <> 'approved' then
    if v_note is null then return jsonb_build_object('status','note_needed'); end if;
    update public.quarter_applications set status = p_decision, note = v_note, decided_at = v_now, decided_by = p_actor, updated_at = v_now where id = v_app.id;
    update public.rails_partners set go_live_requested_at = null, updated_at = v_now where id = p_partner and status = 'testing';
    insert into public.quarter_owner_actions (actor_user_id, action, partner_id, detail) values (p_actor, 'application', p_partner, jsonb_build_object('decision', p_decision));
    return jsonb_build_object('status', p_decision, 'application_id', v_app.id, 'decided_at', v_now);
  end if;

  if p_share is null or p_share < 0 or p_share > 100 then return jsonb_build_object('status','share_needed'); end if;
  if v_partner.status = 'suspended' then return jsonb_build_object('status','off'); end if;
  select * into v_product from public.quarter_products where partner_id = p_partner for update;
  if found and v_product.paid_at is null and v_partner.status = 'testing' then
    if v_product.state <> 'ready' or v_product.url is null or v_product.price_usd is null or v_product.price_usd not in ('199.99','499.99','999.99','1999.99') then
      return jsonb_build_object('status','product_not_ready');
    end if;
    -- The time spent waiting for this review is given back to the trial.
    perform set_config('quarter.trial_shift', 'on', true);
    update public.quarter_products
      set trial_started_at = least(v_now, trial_started_at + (v_now - coalesce(v_app.submitted_at, v_now))),
          trial_warning_at = null, trial_expired_notice_at = null, trial_notice_after = v_now
      where id = v_product.id and trial_started_at is not null;
    perform set_config('quarter.trial_shift', 'off', true);
  end if;
  update public.quarter_applications set status = 'approved', note = null, share = p_share, decided_at = v_now, decided_by = p_actor, updated_at = v_now where id = v_app.id;
  insert into public.quarter_owner_actions (actor_user_id, action, partner_id, detail)
    values (p_actor, 'application', p_partner, jsonb_build_object('decision', 'approved', 'share', p_share));
  return jsonb_build_object('status','approved','application_id', v_app.id, 'decided_at', v_now);
end;
$$;
revoke execute on function public.quarter_decide_application(uuid, uuid, text, numeric, text) from public, anon, authenticated;
grant execute on function public.quarter_decide_application(uuid, uuid, text, numeric, text) to service_role;

-- A business signs its agreement, once. For a business in test mode this is the step that follows approval: a
-- ready-made bank goes live at its agreed share, and a built product gets its invoice and goes live when it is
-- paid. A business that is already live only has its signed agreement recorded.
create function public.quarter_sign_agreement(p_partner uuid, p_user uuid, p_version text, p_party jsonb, p_signature jsonb, p_body jsonb,
  p_hash text, p_quarter jsonb, p_email text default null, p_ip text default null, p_agent text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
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

  update public.rails_partners set status = 'active', revenue_share_pct = coalesce(v_app.share, revenue_share_pct), updated_at = v_now where id = p_partner and status = 'testing';
  insert into public.quarter_owner_actions (actor_user_id, action, partner_id, detail)
    values (coalesce(v_app.decided_by, p_user), 'business_status', p_partner, jsonb_build_object('from', 'testing', 'to', 'active', 'by', 'agreement'));
  return jsonb_build_object('status','live','agreement_id', v_agreement.id, 'number', v_agreement.number, 'signed_at', v_now);
end;
$$;
revoke execute on function public.quarter_sign_agreement(uuid, uuid, text, jsonb, jsonb, jsonb, text, jsonb, text, text, text) from public, anon, authenticated;
grant execute on function public.quarter_sign_agreement(uuid, uuid, text, jsonb, jsonb, jsonb, text, jsonb, text, text, text) to service_role;