alter table public.rails_savings_goals add column if not exists break_state text check (break_state in ('claimed','done'));
alter table public.rails_savings_goals add column if not exists break_fee numeric(14,2) check (break_fee is null or break_fee > 0);
alter table public.rails_savings_goals add column if not exists break_tx uuid;

-- Opening early is claimed once, before the fee is asked for: a goal still locked, with money in it, and a fee no larger than it.
create or replace function public.rails_savings_break_claim(p_partner uuid, p_customer uuid, p_goal uuid, p_fee numeric, p_today date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare g rails_savings_goals;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_customer::text, 7430));
  select * into g from rails_savings_goals where id = p_goal and partner_id = p_partner and customer_id = p_customer for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'no_such_goal'); end if;
  if g.break_state = 'claimed' then return jsonb_build_object('ok', false, 'error', 'breaking'); end if;
  if g.status <> 'saving' or g.saved <= 0 or g.release_on <= p_today then return jsonb_build_object('ok', false, 'error', 'not_locked'); end if;
  if p_fee is null or p_fee <= 0 or p_fee > g.saved then return jsonb_build_object('ok', false, 'error', 'invalid'); end if;
  update rails_savings_goals set break_state = 'claimed', break_fee = p_fee where id = p_goal;
  return jsonb_build_object('ok', true, 'saved', g.saved, 'fee', p_fee);
end $$;

-- Closes a claimed early opening: the goal opens only when the fee was really taken; otherwise it is locked as before.
create or replace function public.rails_savings_break_close(p_partner uuid, p_goal uuid, p_taken boolean, p_tx uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare g rails_savings_goals;
begin
  select * into g from rails_savings_goals where id = p_goal and partner_id = p_partner;
  if not found then return jsonb_build_object('ok', false, 'error', 'no_such_goal'); end if;
  perform pg_advisory_xact_lock(hashtextextended(g.customer_id::text, 7430));
  select * into g from rails_savings_goals where id = p_goal for update;
  if g.break_state is distinct from 'claimed' then return jsonb_build_object('ok', g.break_state = 'done', 'amount', g.saved, 'fee', g.break_fee); end if;
  if p_taken then
    update rails_savings_goals set status = 'released', released_at = now(), break_state = 'done', break_tx = p_tx where id = p_goal;
    return jsonb_build_object('ok', true, 'amount', g.saved, 'fee', g.break_fee, 'locked', rails_savings_locked(g.customer_id));
  end if;
  update rails_savings_goals set break_state = null, break_fee = null, break_tx = null where id = p_goal;
  return jsonb_build_object('ok', false, 'error', 'fee_not_taken');
end $$;

-- Remembers which ledger row carries the fee, so an unclear answer can be looked up later and never sent again.
create or replace function public.rails_savings_break_mark(p_goal uuid, p_tx uuid)
returns void language sql security definer set search_path = public as $$
  update rails_savings_goals set break_tx = p_tx where id = p_goal and break_state = 'claimed'
$$;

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

create or replace function public.rails_savings_release(p_partner uuid, p_customer uuid, p_goal uuid, p_today date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare g rails_savings_goals;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_customer::text, 7430));
  select * into g from rails_savings_goals where id = p_goal and partner_id = p_partner and customer_id = p_customer for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'no_such_goal'); end if;
  if g.status = 'released' then return jsonb_build_object('ok', true, 'amount', g.saved, 'locked', rails_savings_locked(p_customer)); end if;
  -- A fee for opening early may already be on its way: the goal waits for that answer.
  if g.break_state = 'claimed' then return jsonb_build_object('ok', false, 'error', 'breaking'); end if;
  if g.saved > 0 and g.release_on > p_today then return jsonb_build_object('ok', false, 'error', 'still_locked', 'release_on', g.release_on); end if;
  update rails_savings_goals set status = 'released', released_at = now() where id = p_goal;
  return jsonb_build_object('ok', true, 'amount', g.saved, 'locked', rails_savings_locked(p_customer));
end $$;

create or replace function public.rails_savings_release_due(p_today date, p_limit int)
returns table (partner_id uuid, customer_id uuid) language plpgsql security definer set search_path = public as $$
begin
  return query
  with due as (
    select id from rails_savings_goals where status = 'saving' and release_on <= p_today and break_state is null order by release_on limit greatest(1, least(coalesce(p_limit, 50), 200)) for update skip locked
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
        'breaking', g.break_state = 'claimed', 'early_fee', case when g.break_state = 'done' then to_char(g.break_fee, 'FM999999999990.00') else null end) as j,
        case when g.status = 'saving' then 0 else 1 end as o, g.release_on as d
      from rails_savings_goals g
      where g.partner_id = p_partner and g.customer_id = p_customer and (g.status = 'saving' or (g.released_at > now() - interval '30 days' and g.saved > 0))
      order by 2, 3 limit 20) x), '[]'::jsonb))
$$;

revoke all on function public.rails_savings_break_claim(uuid, uuid, uuid, numeric, date) from public, anon, authenticated;
revoke all on function public.rails_savings_break_close(uuid, uuid, boolean, uuid) from public, anon, authenticated;
revoke all on function public.rails_savings_break_mark(uuid, uuid) from public, anon, authenticated;
grant execute on function public.rails_savings_break_claim(uuid, uuid, uuid, numeric, date), public.rails_savings_break_close(uuid, uuid, boolean, uuid), public.rails_savings_break_mark(uuid, uuid) to service_role;