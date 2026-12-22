create table public.quarter_applications (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null unique references public.rails_partners(id) on delete cascade,
  status text not null default 'draft' check (status in ('draft','submitted','changes','approved','declined')),
  answers jsonb not null default '{}'::jsonb,
  note text,
  share numeric check (share is null or (share >= 0 and share <= 100)),
  submitted_at timestamptz,
  decided_at timestamptz,
  decided_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.quarter_applications is 'A business''s application to go live: its KYC answers and where Quarter''s review stands. Written only by the server.';
create index quarter_applications_waiting on public.quarter_applications (submitted_at) where status = 'submitted';
grant select, insert, update, delete on public.quarter_applications to service_role;
alter table public.quarter_applications enable row level security;
revoke all on public.quarter_applications from public, anon, authenticated;

create sequence public.quarter_invoice_seq start 1001;
revoke all on sequence public.quarter_invoice_seq from public, anon, authenticated;

create table public.quarter_invoices (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null references public.rails_partners(id) on delete cascade,
  number text not null unique,
  ref text not null unique,
  description text not null,
  amount_usd numeric not null check (amount_usd > 0),
  status text not null default 'open' check (status in ('open','paid','void')),
  billed_to jsonb not null default '{}'::jsonb,
  issued_at timestamptz not null default now(),
  paid_at timestamptz,
  created_at timestamptz not null default now()
);
comment on table public.quarter_invoices is 'Quarter''s invoices to a business (a built product''s launch). One per thing charged (ref). Written only by the server.';
create index quarter_invoices_partner on public.quarter_invoices (partner_id, issued_at desc);
grant select, insert, update on public.quarter_invoices to service_role;
alter table public.quarter_invoices enable row level security;
revoke all on public.quarter_invoices from public, anon, authenticated;

alter table public.rails_credit_topups add column invoice_id uuid references public.quarter_invoices(id) on delete set null;
create index rails_credit_topups_invoice on public.rails_credit_topups (invoice_id) where invoice_id is not null;

alter table public.quarter_owner_actions drop constraint if exists quarter_owner_actions_action_check;
alter table public.quarter_owner_actions add constraint quarter_owner_actions_action_check
  check (action in ('business_status', 'business_share', 'customer_hold', 'customer_release', 'price', 'application'));

-- The trial clock never moves, except when a review's waiting time is given back by quarter_decide_application.
create or replace function public.quarter_trial_start() returns trigger language plpgsql set search_path = public as $$
begin
  if new.state = 'ready' and new.trial_started_at is null then new.trial_started_at = now(); end if;
  if tg_op = 'UPDATE' and old.trial_started_at is not null and coalesce(current_setting('quarter.trial_shift', true), '') <> 'on' then
    new.trial_started_at = old.trial_started_at;
  end if;
  return new;
end $$;
revoke all on function public.quarter_trial_start() from public, anon, authenticated;

-- Quarter's owner decides a waiting application. A ready-made bank goes live at once and free; a built product
-- gets its invoice and stays in test mode until that invoice is paid.
create function public.quarter_decide_application(p_actor uuid, p_partner uuid, p_decision text, p_share numeric default null, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_partner public.rails_partners%rowtype;
  v_app public.quarter_applications%rowtype;
  v_product public.quarter_products%rowtype;
  v_invoice public.quarter_invoices%rowtype;
  v_has boolean;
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
  v_has := found;

  if v_has and v_product.paid_at is null and v_partner.status = 'testing' then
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
    insert into public.quarter_invoices (partner_id, number, ref, description, amount_usd, billed_to)
      values (p_partner, 'QTR-' || to_char(v_now, 'YYYY') || '-' || lpad(nextval('public.quarter_invoice_seq')::text, 5, '0'),
              'product:' || v_product.id::text, 'Product launch', v_product.price_usd::numeric,
              jsonb_build_object('name', coalesce(nullif(v_app.answers->>'legal_name', ''), v_partner.name),
                                 'address_line', v_app.answers->>'address_line', 'city', v_app.answers->>'city', 'state', v_app.answers->>'state'))
      on conflict (ref) do update set billed_to = excluded.billed_to
      returning * into v_invoice;
    update public.quarter_applications set status = 'approved', note = null, share = p_share, decided_at = v_now, decided_by = p_actor, updated_at = v_now where id = v_app.id;
    insert into public.quarter_owner_actions (actor_user_id, action, partner_id, detail)
      values (p_actor, 'application', p_partner, jsonb_build_object('decision', 'approved', 'invoice', v_invoice.number, 'share', p_share));
    return jsonb_build_object('status','invoiced','invoice_id', v_invoice.id, 'application_id', v_app.id, 'decided_at', v_now);
  end if;

  update public.rails_partners set status = 'active', revenue_share_pct = p_share, updated_at = v_now where id = p_partner and status = 'testing';
  update public.quarter_applications set status = 'approved', note = null, share = p_share, decided_at = v_now, decided_by = p_actor, updated_at = v_now where id = v_app.id;
  insert into public.quarter_owner_actions (actor_user_id, action, partner_id, detail)
    values (p_actor, 'application', p_partner, jsonb_build_object('decision', 'approved', 'share', p_share));
  if v_partner.status = 'testing' then
    insert into public.quarter_owner_actions (actor_user_id, action, partner_id, detail)
      values (p_actor, 'business_status', p_partner, jsonb_build_object('from', 'testing', 'to', 'active'));
  end if;
  return jsonb_build_object('status','live','application_id', v_app.id, 'decided_at', v_now, 'went_live', v_partner.status = 'testing');
end;
$$;
revoke execute on function public.quarter_decide_application(uuid, uuid, text, numeric, text) from public, anon, authenticated;
grant execute on function public.quarter_decide_application(uuid, uuid, text, numeric, text) to service_role;

-- Pays an invoice from the business's credit, once, and opens real customers and money for an approved business.
create function public.settle_quarter_invoice(p_invoice uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_inv public.quarter_invoices%rowtype;
  v_app public.quarter_applications%rowtype;
  v_res jsonb;
  v_partner uuid;
  v_live boolean := false;
  v_now timestamptz := now();
begin
  select partner_id into v_partner from public.quarter_invoices where id = p_invoice;
  if not found then return jsonb_build_object('status','not_found'); end if;
  -- The business first, then its invoice: the same order every other step takes.
  perform 1 from public.rails_partners where id = v_partner for update;
  select * into v_inv from public.quarter_invoices where id = p_invoice for update;
  if v_inv.status = 'paid' then return jsonb_build_object('status','already','paid_at', v_inv.paid_at, 'went_live', false); end if;
  if v_inv.status = 'void' then return jsonb_build_object('status','void'); end if;
  v_res := public.settle_quarter_launch(v_inv.partner_id, v_inv.amount_usd);
  if coalesce(v_res->>'status', '') not in ('paid','already') then return v_res; end if;
  update public.quarter_invoices set status = 'paid', paid_at = v_now where id = v_inv.id;
  select * into v_app from public.quarter_applications where partner_id = v_inv.partner_id;
  if found and v_app.status = 'approved' then
    update public.rails_partners set status = 'active', revenue_share_pct = coalesce(v_app.share, revenue_share_pct), updated_at = v_now
      where id = v_inv.partner_id and status = 'testing';
    v_live := found;
  end if;
  return jsonb_build_object('status','paid','paid_at', v_now, 'went_live', v_live);
end;
$$;
revoke execute on function public.settle_quarter_invoice(uuid) from public, anon, authenticated;
grant execute on function public.settle_quarter_invoice(uuid) to service_role;