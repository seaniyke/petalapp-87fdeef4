alter table public.rails_partners add column if not exists savings boolean not null default false;
alter table public.rails_partners drop constraint if exists rails_partners_product_type_check;
alter table public.rails_partners add constraint rails_partners_product_type_check check (product_type in ('thrift', 'remittance', 'wallet', 'crypto', 'savings'));
alter table public.rails_customers add column if not exists savings_locked numeric(14,2) not null default 0;
comment on column public.rails_customers.savings_locked is 'Copy of the money this customer has set aside in savings goals still locked; written only by the goals trigger.';

create table public.rails_savings_goals (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null references public.rails_partners(id) on delete cascade,
  customer_id uuid not null references public.rails_customers(id),
  name text not null check (char_length(name) between 2 and 40),
  target numeric(14,2) not null check (target >= 1000 and target <= 50000000 and target = trunc(target)),
  saved numeric(14,2) not null default 0 check (saved >= 0),
  release_on date not null,
  plan_every text check (plan_every in ('daily','weekly','monthly')),
  plan_amount numeric(14,2) check (plan_amount is null or (plan_amount >= 100 and plan_amount <= 5000000 and plan_amount = trunc(plan_amount))),
  status text not null default 'saving' check (status in ('saving','released')),
  started_on date not null,
  created_at timestamptz not null default now(),
  released_at timestamptz,
  check ((plan_every is null) = (plan_amount is null))
);
create index rails_savings_goals_customer on public.rails_savings_goals(customer_id, status);
create index rails_savings_goals_partner on public.rails_savings_goals(partner_id, status, release_on);

create table public.rails_savings_entries (
  id uuid primary key default gen_random_uuid(),
  goal_id uuid not null references public.rails_savings_goals(id) on delete cascade,
  partner_id uuid not null references public.rails_partners(id) on delete cascade,
  customer_id uuid not null references public.rails_customers(id),
  amount numeric(14,2) not null check (amount >= 100 and amount = trunc(amount)),
  idempotency_key text not null,
  created_at timestamptz not null default now(),
  unique (partner_id, idempotency_key)
);
create index rails_savings_entries_goal on public.rails_savings_entries(goal_id, created_at desc);
create index rails_savings_entries_customer on public.rails_savings_entries(customer_id);

create table public.rails_savings_spends (
  customer_id uuid not null references public.rails_customers(id) on delete cascade,
  key text not null,
  amount numeric(14,2) not null check (amount > 0),
  created_at timestamptz not null default now(),
  primary key (customer_id, key)
);

alter table public.rails_savings_goals enable row level security;
alter table public.rails_savings_entries enable row level security;
alter table public.rails_savings_spends enable row level security;
revoke all on public.rails_savings_goals, public.rails_savings_entries, public.rails_savings_spends from anon, authenticated;
grant all on public.rails_savings_goals, public.rails_savings_entries, public.rails_savings_spends to service_role;

-- The customer's copy of what is set aside follows the goals, whichever path changed them.
create or replace function public.rails_savings_sync() returns trigger language plpgsql security definer set search_path = public as $$
declare v_customer uuid := coalesce(new.customer_id, old.customer_id);
begin
  update rails_customers set savings_locked = coalesce((select sum(saved) from rails_savings_goals where customer_id = v_customer and status = 'saving'), 0) where id = v_customer;
  return null;
end $$;
create trigger rails_savings_goals_sync after insert or delete or update of saved, status on public.rails_savings_goals
  for each row execute function public.rails_savings_sync();

create or replace function public.rails_savings_locked(p_customer uuid)
returns numeric language sql stable security definer set search_path = public as $$
  select coalesce(sum(saved), 0) from rails_savings_goals where customer_id = p_customer and status = 'saving'
$$;

-- Whether this person may save: this business's own customer, with a confirmed bank account, not on hold.
create or replace function public.rails_savings_may(p_partner uuid, p_customer uuid)
returns text language sql stable security definer set search_path = public as $$
  select case
    when not exists (select 1 from rails_partners where id = p_partner and savings) then 'savings_off'
    when c.id is null or c.pooled then 'not_found'
    when c.held_at is not null then 'customer_on_hold'
    when coalesce(c.safehaven_account_number, '') = '' then 'verify_first'
    else null end
  from (select 1) one left join rails_customers c on c.id = p_customer and c.partner_id = p_partner
$$;

create or replace function public.rails_savings_create(p_partner uuid, p_customer uuid, p_name text, p_target numeric, p_release date, p_every text, p_amount numeric, p_today date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_no text; v_id uuid;
begin
  v_no := rails_savings_may(p_partner, p_customer);
  if v_no is not null then return jsonb_build_object('ok', false, 'error', v_no); end if;
  if p_release is null or p_release <= p_today or p_release > p_today + 366 then return jsonb_build_object('ok', false, 'error', 'bad_date'); end if;
  perform pg_advisory_xact_lock(hashtextextended(p_customer::text, 7430));
  if (select count(*) from rails_savings_goals where customer_id = p_customer and status = 'saving') >= 10 then
    return jsonb_build_object('ok', false, 'error', 'too_many_goals');
  end if;
  insert into rails_savings_goals(partner_id, customer_id, name, target, release_on, plan_every, plan_amount, started_on)
  values (p_partner, p_customer, btrim(p_name), p_target, p_release, p_every, p_amount, p_today) returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id);
exception when check_violation then
  return jsonb_build_object('ok', false, 'error', 'invalid');
end $$;

-- Sets money aside. The balance is what the bank says is free right now; the amount must fit under it after what
-- is already set aside and what is about to leave. Refused while an account-linked card is still active.
create or replace function public.rails_savings_add(p_partner uuid, p_customer uuid, p_goal uuid, p_amount numeric, p_balance numeric, p_key text, p_today date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_no text; g rails_savings_goals; e rails_savings_entries; v_locked numeric; v_holds numeric; v_free numeric;
begin
  v_no := rails_savings_may(p_partner, p_customer);
  if v_no is not null then return jsonb_build_object('ok', false, 'error', v_no); end if;
  if p_amount is null or p_amount < 100 or p_amount <> trunc(p_amount) or p_balance is null or coalesce(p_key, '') = '' then return jsonb_build_object('ok', false, 'error', 'invalid'); end if;
  perform pg_advisory_xact_lock(hashtextextended(p_customer::text, 7430));
  select * into e from rails_savings_entries where partner_id = p_partner and idempotency_key = p_key;
  if found then
    if e.goal_id = p_goal and e.customer_id = p_customer and e.amount = p_amount then
      return jsonb_build_object('ok', true, 'replayed', true, 'saved', (select saved from rails_savings_goals where id = p_goal), 'locked', rails_savings_locked(p_customer));
    end if;
    return jsonb_build_object('ok', false, 'error', 'conflict');
  end if;
  select * into g from rails_savings_goals where id = p_goal and partner_id = p_partner and customer_id = p_customer for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'no_such_goal'); end if;
  if g.status <> 'saving' or g.release_on <= p_today then return jsonb_build_object('ok', false, 'error', 'goal_ended'); end if;
  if exists (select 1 from rails_cards where customer_id = p_customer and funding = 'account' and status = 'active') then
    return jsonb_build_object('ok', false, 'error', 'card_active');
  end if;
  if exists (select 1 from rails_transactions where customer_id = p_customer and status = 'pending' and created_at > now() - interval '2 minutes') then
    return jsonb_build_object('ok', false, 'error', 'payment_in_flight');
  end if;
  v_locked := rails_savings_locked(p_customer);
  select coalesce(sum(amount), 0) into v_holds from rails_savings_spends where customer_id = p_customer and created_at > now() - interval '2 minutes';
  v_free := greatest(0, p_balance - v_locked - v_holds);
  if v_free < p_amount then return jsonb_build_object('ok', false, 'error', 'not_enough', 'free', to_char(v_free, 'FM999999999990.00')); end if;
  insert into rails_savings_entries(goal_id, partner_id, customer_id, amount, idempotency_key) values (p_goal, p_partner, p_customer, p_amount, p_key);
  update rails_savings_goals set saved = saved + p_amount where id = p_goal;
  return jsonb_build_object('ok', true, 'saved', g.saved + p_amount, 'locked', v_locked + p_amount);
end $$;

-- Asked before money leaves a saver's account: the payment must fit in what is free after savings and after any
-- other payment still on its way. A payment that fits is noted for two minutes so a second one cannot use the same room.
create or replace function public.rails_savings_spend(p_customer uuid, p_key text, p_amount numeric, p_balance numeric)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_locked numeric; v_holds numeric; v_free numeric;
begin
  if p_amount is null or p_amount <= 0 or p_balance is null or coalesce(p_key, '') = '' then return jsonb_build_object('ok', false, 'error', 'invalid'); end if;
  perform pg_advisory_xact_lock(hashtextextended(p_customer::text, 7430));
  v_locked := rails_savings_locked(p_customer);
  if v_locked <= 0 then return jsonb_build_object('ok', true, 'locked', '0.00'); end if;
  delete from rails_savings_spends where customer_id = p_customer and created_at < now() - interval '1 day';
  select coalesce(sum(amount), 0) into v_holds from rails_savings_spends where customer_id = p_customer and key <> p_key and created_at > now() - interval '2 minutes';
  v_free := greatest(0, p_balance - v_locked - v_holds);
  if v_free < p_amount then
    return jsonb_build_object('ok', false, 'locked', to_char(v_locked, 'FM999999999990.00'), 'free', to_char(v_free, 'FM999999999990.00'));
  end if;
  insert into rails_savings_spends(customer_id, key, amount) values (p_customer, p_key, p_amount)
  on conflict (customer_id, key) do update set amount = excluded.amount, created_at = now();
  return jsonb_build_object('ok', true, 'locked', to_char(v_locked, 'FM999999999990.00'), 'free', to_char(v_free - p_amount, 'FM999999999990.00'));
end $$;

-- Releases one goal: any time while nothing is in it, otherwise only on or after its date.
create or replace function public.rails_savings_release(p_partner uuid, p_customer uuid, p_goal uuid, p_today date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare g rails_savings_goals;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_customer::text, 7430));
  select * into g from rails_savings_goals where id = p_goal and partner_id = p_partner and customer_id = p_customer for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'no_such_goal'); end if;
  if g.status = 'released' then return jsonb_build_object('ok', true, 'amount', g.saved, 'locked', rails_savings_locked(p_customer)); end if;
  if g.saved > 0 and g.release_on > p_today then return jsonb_build_object('ok', false, 'error', 'still_locked', 'release_on', g.release_on); end if;
  update rails_savings_goals set status = 'released', released_at = now() where id = p_goal;
  return jsonb_build_object('ok', true, 'amount', g.saved, 'locked', rails_savings_locked(p_customer));
end $$;

-- Releases every goal whose day has come; answers with the customers it touched, so their cards can be switched back on.
create or replace function public.rails_savings_release_due(p_today date, p_limit int)
returns table (partner_id uuid, customer_id uuid) language plpgsql security definer set search_path = public as $$
begin
  return query
  with due as (
    select id from rails_savings_goals where status = 'saving' and release_on <= p_today order by release_on limit greatest(1, least(coalesce(p_limit, 50), 200)) for update skip locked
  ), done as (
    update rails_savings_goals g set status = 'released', released_at = now() from due where g.id = due.id returning g.partner_id, g.customer_id
  )
  select distinct d.partner_id, d.customer_id from done d;
end $$;

-- Cards paused for savings that may be switched back on: only when nothing is set aside any more. They are marked
-- active here, under the same lock that guards setting money aside, before the card maker is asked.
create or replace function public.rails_savings_wake_cards(p_customer uuid)
returns setof public.rails_cards language plpgsql security definer set search_path = public as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(p_customer::text, 7430));
  if rails_savings_locked(p_customer) > 0 then return; end if;
  return query update rails_cards set status = 'active', frozen_reason = null, updated_at = now()
    where customer_id = p_customer and frozen_reason = 'savings' and status = 'inactive' returning *;
end $$;

-- The customer's own goals: those still saving first (soonest release first), then the last few released.
create or replace function public.rails_savings_mine(p_partner uuid, p_customer uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'locked', to_char(rails_savings_locked(p_customer), 'FM999999999990.00'),
    'paused_cards', (select count(*) from rails_cards where customer_id = p_customer and frozen_reason = 'savings' and status = 'inactive'),
    'goals', coalesce((select jsonb_agg(x.j order by x.o, x.d) from (
      select jsonb_build_object('id', g.id, 'name', g.name, 'target', to_char(g.target, 'FM999999999990.00'), 'saved', to_char(g.saved, 'FM999999999990.00'),
        'release_on', g.release_on, 'every', g.plan_every, 'step', case when g.plan_amount is null then null else to_char(g.plan_amount, 'FM999999999990.00') end,
        'started_on', g.started_on, 'status', g.status, 'adds', (select count(*) from rails_savings_entries e where e.goal_id = g.id)) as j,
        case when g.status = 'saving' then 0 else 1 end as o, g.release_on as d
      from rails_savings_goals g
      where g.partner_id = p_partner and g.customer_id = p_customer and (g.status = 'saving' or (g.released_at > now() - interval '30 days' and g.saved > 0))
      order by 2, 3 limit 20) x), '[]'::jsonb))
$$;

-- The business's own view: totals, and its customers' goals a page at a time, soonest release first. Read only.
create or replace function public.rails_savings_partner_goals(p_partner uuid, p_today date, p_offset int, p_limit int)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'total', (select count(*) from rails_savings_goals where partner_id = p_partner and status = 'saving'),
    'savers', (select count(distinct customer_id) from rails_savings_goals where partner_id = p_partner and status = 'saving' and saved > 0),
    'saved', to_char(coalesce((select sum(saved) from rails_savings_goals where partner_id = p_partner and status = 'saving'), 0), 'FM999999999990.00'),
    'due_soon', (select count(*) from rails_savings_goals where partner_id = p_partner and status = 'saving' and release_on <= p_today + 7),
    'goals', coalesce((select jsonb_agg(x.j order by x.d, x.c) from (
      select jsonb_build_object('id', g.id, 'name', g.name, 'customer', btrim(coalesce(c.first_name, '') || ' ' || coalesce(c.last_name, '')), 'target', to_char(g.target, 'FM999999999990.00'),
        'saved', to_char(g.saved, 'FM999999999990.00'), 'release_on', g.release_on, 'every', g.plan_every,
        'step', case when g.plan_amount is null then null else to_char(g.plan_amount, 'FM999999999990.00') end, 'started_on', g.started_on, 'created_at', g.created_at) as j,
        g.release_on as d, g.created_at as c
      from rails_savings_goals g join rails_customers c on c.id = g.customer_id
      where g.partner_id = p_partner and g.status = 'saving'
      order by g.release_on, g.created_at offset greatest(0, coalesce(p_offset, 0)) limit greatest(1, least(coalesce(p_limit, 4), 50))) x), '[]'::jsonb))
$$;

revoke all on function public.rails_savings_sync() from public, anon, authenticated;
revoke all on function public.rails_savings_locked(uuid) from public, anon, authenticated;
revoke all on function public.rails_savings_may(uuid, uuid) from public, anon, authenticated;
revoke all on function public.rails_savings_create(uuid, uuid, text, numeric, date, text, numeric, date) from public, anon, authenticated;
revoke all on function public.rails_savings_add(uuid, uuid, uuid, numeric, numeric, text, date) from public, anon, authenticated;
revoke all on function public.rails_savings_spend(uuid, text, numeric, numeric) from public, anon, authenticated;
revoke all on function public.rails_savings_release(uuid, uuid, uuid, date) from public, anon, authenticated;
revoke all on function public.rails_savings_release_due(date, int) from public, anon, authenticated;
revoke all on function public.rails_savings_wake_cards(uuid) from public, anon, authenticated;
revoke all on function public.rails_savings_mine(uuid, uuid) from public, anon, authenticated;
revoke all on function public.rails_savings_partner_goals(uuid, date, int, int) from public, anon, authenticated;
grant execute on function public.rails_savings_locked(uuid), public.rails_savings_may(uuid, uuid), public.rails_savings_create(uuid, uuid, text, numeric, date, text, numeric, date),
  public.rails_savings_add(uuid, uuid, uuid, numeric, numeric, text, date), public.rails_savings_spend(uuid, text, numeric, numeric), public.rails_savings_release(uuid, uuid, uuid, date),
  public.rails_savings_release_due(date, int), public.rails_savings_wake_cards(uuid), public.rails_savings_mine(uuid, uuid), public.rails_savings_partner_goals(uuid, date, int, int) to service_role;