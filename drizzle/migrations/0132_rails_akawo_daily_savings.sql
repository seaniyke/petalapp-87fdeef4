alter table public.rails_partners add column if not exists akawo boolean not null default false;
alter table public.rails_partners drop constraint if exists rails_partners_product_type_check;
alter table public.rails_partners add constraint rails_partners_product_type_check check (product_type in ('thrift', 'remittance', 'wallet', 'crypto', 'savings', 'akawo'));

alter table public.rails_savings_goals add column if not exists kind text not null default 'goal' check (kind in ('goal', 'akawo'));
alter table public.rails_savings_goals add column if not exists keep numeric(14,2) check (keep is null or keep > 0);
alter table public.rails_savings_goals add column if not exists keep_tries int not null default 0;
alter table public.rails_savings_goals add constraint rails_savings_goals_akawo_keep check ((kind = 'akawo') = (keep is not null));
comment on column public.rails_savings_goals.keep is 'Akawo card only: one day''s amount, kept by the business when the card closes.';

-- Whether this person may save here: the business offers goals or Akawo cards.
create or replace function public.rails_savings_may(p_partner uuid, p_customer uuid)
returns text language sql stable security definer set search_path = public as $$
  select case
    when not exists (select 1 from rails_partners where id = p_partner and (savings or akawo)) then 'savings_off'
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
  if not exists (select 1 from rails_partners where id = p_partner and savings) then return jsonb_build_object('ok', false, 'error', 'savings_off'); end if;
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

-- An Akawo card: the same amount each day for a set number of days; one day's amount is the business's when it closes.
create or replace function public.rails_akawo_create(p_partner uuid, p_customer uuid, p_name text, p_amount numeric, p_days int, p_today date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_no text; v_id uuid;
begin
  v_no := rails_savings_may(p_partner, p_customer);
  if v_no is not null then return jsonb_build_object('ok', false, 'error', v_no); end if;
  if not exists (select 1 from rails_partners where id = p_partner and akawo) then return jsonb_build_object('ok', false, 'error', 'savings_off'); end if;
  if p_amount is null or p_amount < 100 or p_amount > 500000 or p_amount <> trunc(p_amount) or p_days is null or p_days < 28 or p_days > 31 then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_customer::text, 7430));
  if (select count(*) from rails_savings_goals where customer_id = p_customer and status = 'saving' and kind = 'akawo') >= 3 then
    return jsonb_build_object('ok', false, 'error', 'too_many_goals');
  end if;
  insert into rails_savings_goals(partner_id, customer_id, name, target, release_on, plan_every, plan_amount, started_on, kind, keep)
  values (p_partner, p_customer, btrim(p_name), p_amount * p_days, p_today + p_days, 'daily', p_amount, p_today, 'akawo', p_amount) returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id);
exception when check_violation then
  return jsonb_build_object('ok', false, 'error', 'invalid');
end $$;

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
  if g.status <> 'saving' or g.release_on <= p_today or g.break_state is not null then return jsonb_build_object('ok', false, 'error', 'goal_ended'); end if;
  -- An Akawo card is marked in whole days, and never past its last day.
  if g.kind = 'akawo' and (mod(p_amount, g.plan_amount) <> 0 or g.saved + p_amount > g.target) then return jsonb_build_object('ok', false, 'error', 'whole_days'); end if;
  if exists (select 1 from rails_transactions where customer_id = p_customer and status = 'pending' and created_at > now() - interval '2 minutes') then
    return jsonb_build_object('ok', false, 'error', 'payment_in_flight');
  end if;
  v_locked := rails_savings_locked(p_customer);
  select coalesce(sum(amount), 0) into v_holds from rails_savings_spends where customer_id = p_customer and created_at > now() - interval '2 minutes';
  v_free := greatest(0, p_balance - v_locked - v_holds);
  if v_free < p_amount then return jsonb_build_object('ok', false, 'error', 'not_enough', 'free', to_char(v_free, 'FM999999999990.00')); end if;
  if exists (select 1 from rails_cards where customer_id = p_customer and funding = 'account' and status = 'active') then
    return jsonb_build_object('ok', false, 'error', 'card_active');
  end if;
  insert into rails_savings_entries(goal_id, partner_id, customer_id, amount, idempotency_key) values (p_goal, p_partner, p_customer, p_amount, p_key);
  update rails_savings_goals set saved = saved + p_amount where id = p_goal;
  return jsonb_build_object('ok', true, 'saved', g.saved + p_amount, 'locked', v_locked + p_amount);
end $$;

-- Whether an Akawo card must still have its kept day taken before it opens: money in it, nothing claimed, fewer than
-- three tries, and no more than three days past its day (after that it opens free rather than stay locked).
create or replace function public.rails_akawo_keep_due(g public.rails_savings_goals, p_today date)
returns boolean language sql immutable as $$
  select g.kind = 'akawo' and g.status = 'saving' and g.saved > 0 and g.break_state is null and g.keep_tries < 3 and g.release_on > p_today - 3
$$;

-- Claimed once before the fee is asked for. A goal only before its day; an Akawo card at any time, counted as a try.
create or replace function public.rails_savings_break_claim(p_partner uuid, p_customer uuid, p_goal uuid, p_fee numeric, p_today date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare g rails_savings_goals;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_customer::text, 7430));
  select * into g from rails_savings_goals where id = p_goal and partner_id = p_partner and customer_id = p_customer for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'no_such_goal'); end if;
  if g.break_state = 'claimed' then return jsonb_build_object('ok', false, 'error', 'breaking'); end if;
  if g.status <> 'saving' or g.saved <= 0 or (g.release_on <= p_today and not rails_akawo_keep_due(g, p_today)) then return jsonb_build_object('ok', false, 'error', 'not_locked'); end if;
  if p_fee is null or p_fee <= 0 or p_fee > g.saved then return jsonb_build_object('ok', false, 'error', 'invalid'); end if;
  if g.kind = 'akawo' and p_fee <> least(g.keep, g.saved) then return jsonb_build_object('ok', false, 'error', 'invalid'); end if;
  update rails_savings_goals set break_state = 'claimed', break_fee = p_fee, break_tx = null, break_at = now(), keep_tries = keep_tries + (case when kind = 'akawo' then 1 else 0 end) where id = p_goal;
  return jsonb_build_object('ok', true, 'saved', g.saved, 'fee', p_fee);
end $$;

create or replace function public.rails_savings_release(p_partner uuid, p_customer uuid, p_goal uuid, p_today date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare g rails_savings_goals;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_customer::text, 7430));
  select * into g from rails_savings_goals where id = p_goal and partner_id = p_partner and customer_id = p_customer for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'no_such_goal'); end if;
  if g.status = 'released' then return jsonb_build_object('ok', true, 'amount', g.saved, 'locked', rails_savings_locked(p_customer)); end if;
  -- Before its day a fee for opening early may be on its way, and the goal waits for that answer. On its day it opens regardless.
  if g.break_state = 'claimed' and g.release_on > p_today then return jsonb_build_object('ok', false, 'error', 'breaking'); end if;
  if g.saved > 0 and g.release_on > p_today then return jsonb_build_object('ok', false, 'error', 'still_locked', 'release_on', g.release_on); end if;
  -- An Akawo card's kept day is taken first.
  if rails_akawo_keep_due(g, p_today) then return jsonb_build_object('ok', false, 'error', 'keep_first'); end if;
  update rails_savings_goals set status = 'released', released_at = now() where id = p_goal;
  return jsonb_build_object('ok', true, 'amount', g.saved, 'locked', rails_savings_locked(p_customer));
end $$;

create or replace function public.rails_savings_release_due(p_today date, p_limit int)
returns table (partner_id uuid, customer_id uuid) language plpgsql security definer set search_path = public as $$
begin
  return query
  with due as (
    select g.id from rails_savings_goals g where g.status = 'saving' and g.release_on <= p_today and not rails_akawo_keep_due(g, p_today)
    order by g.release_on limit greatest(1, least(coalesce(p_limit, 50), 200)) for update skip locked
  ), done as (
    update rails_savings_goals g set status = 'released', released_at = now() from due where g.id = due.id returning g.partner_id, g.customer_id
  )
  select distinct d.partner_id, d.customer_id from done d;
end $$;

create or replace function public.rails_savings_mine(p_partner uuid, p_customer uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'locked', to_char(rails_savings_locked(p_customer), 'FM999999999990.00'),
    'paused_cards', (select count(*) from rails_cards where customer_id = p_customer and frozen_reason = 'savings' and status = 'inactive'),
    'goals', coalesce((select jsonb_agg(x.j order by x.o, x.d) from (
      select jsonb_build_object('id', g.id, 'name', g.name, 'target', to_char(g.target, 'FM999999999990.00'), 'saved', to_char(g.saved, 'FM999999999990.00'),
        'release_on', g.release_on, 'every', g.plan_every, 'step', case when g.plan_amount is null then null else to_char(g.plan_amount, 'FM999999999990.00') end,
        'started_on', g.started_on, 'status', g.status, 'adds', (select count(*) from rails_savings_entries e where e.goal_id = g.id),
        'breaking', g.break_state = 'claimed', 'early_fee', case when g.break_state = 'done' then to_char(g.break_fee, 'FM999999999990.00') else null end,
        'kind', g.kind, 'keep', case when g.keep is null then null else to_char(g.keep, 'FM999999999990.00') end) as j,
        case when g.status = 'saving' then 0 else 1 end as o, g.release_on as d
      from rails_savings_goals g
      where g.partner_id = p_partner and g.customer_id = p_customer and (g.status = 'saving' or (g.released_at > now() - interval '30 days' and g.saved > 0))
      order by 2, 3 limit 20) x), '[]'::jsonb))
$$;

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
        'step', case when g.plan_amount is null then null else to_char(g.plan_amount, 'FM999999999990.00') end, 'started_on', g.started_on, 'created_at', g.created_at, 'kind', g.kind) as j,
        g.release_on as d, g.created_at as c
      from rails_savings_goals g join rails_customers c on c.id = g.customer_id
      where g.partner_id = p_partner and g.status = 'saving'
      order by g.release_on, g.created_at offset greatest(0, coalesce(p_offset, 0)) limit greatest(1, least(coalesce(p_limit, 4), 50))) x), '[]'::jsonb))
$$;

-- Akawo cards whose day has come and whose kept day has not been asked for yet.
create or replace function public.rails_akawo_due(p_today date, p_limit int)
returns table (id uuid, partner_id uuid, customer_id uuid) language sql stable security definer set search_path = public as $$
  select g.id, g.partner_id, g.customer_id from rails_savings_goals g
  where g.release_on <= p_today and rails_akawo_keep_due(g, p_today) order by g.release_on limit greatest(1, least(coalesce(p_limit, 20), 100))
$$;

revoke all on function public.rails_akawo_create(uuid, uuid, text, numeric, int, date) from public, anon, authenticated;
revoke all on function public.rails_akawo_keep_due(public.rails_savings_goals, date) from public, anon, authenticated;
revoke all on function public.rails_akawo_due(date, int) from public, anon, authenticated;
grant execute on function public.rails_akawo_create(uuid, uuid, text, numeric, int, date), public.rails_akawo_keep_due(public.rails_savings_goals, date), public.rails_akawo_due(date, int) to service_role;