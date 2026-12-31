alter table public.rails_savings_goals add column if not exists auto boolean not null default false;
alter table public.rails_savings_goals add column if not exists auto_tried_on date;

-- The saver's own switch: on only for a goal that has a plan and is still saving.
create or replace function public.rails_savings_set_auto(p_partner uuid, p_customer uuid, p_goal uuid, p_on boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare g rails_savings_goals;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_customer::text, 7430));
  select * into g from rails_savings_goals where id = p_goal and partner_id = p_partner and customer_id = p_customer for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'no_such_goal'); end if;
  if coalesce(p_on, false) and (g.status <> 'saving' or g.plan_every is null) then return jsonb_build_object('ok', false, 'error', 'no_plan'); end if;
  update rails_savings_goals set auto = coalesce(p_on, false), auto_tried_on = null where id = p_goal;
  return jsonb_build_object('ok', true, 'auto', coalesce(p_on, false));
end $$;

-- What a goal's own plan says should be in it by a day, less what is: never more than what is left to its target.
create or replace function public.rails_savings_behind(g public.rails_savings_goals, p_today date)
returns numeric language sql immutable as $$
  select case when g.status <> 'saving' or g.plan_every is null or g.plan_amount is null then 0 else greatest(0, least(g.target,
    (case g.plan_every
      when 'daily' then greatest(0, p_today - g.started_on)
      when 'weekly' then floor(greatest(0, p_today - g.started_on) / 7.0)
      else greatest(0, (extract(year from p_today)::int - extract(year from g.started_on)::int) * 12 + extract(month from p_today)::int - extract(month from g.started_on)::int
        - case when extract(day from p_today) < extract(day from g.started_on) then 1 else 0 end) end + 1) * g.plan_amount) - g.saved) end
$$;

-- Goals whose saver asked for the plan to be followed for them and that are behind today. Each is claimed for the
-- day as it is listed, so a goal is tried once a day however many workers look.
create or replace function public.rails_savings_auto_due(p_today date, p_limit int)
returns table (id uuid, partner_id uuid, customer_id uuid, due numeric) language plpgsql security definer set search_path = public as $$
begin
  return query
  with pick as (
    select g.id from rails_savings_goals g
    where g.auto and g.status = 'saving' and g.release_on > p_today and g.break_state is null
      and (g.auto_tried_on is null or g.auto_tried_on < p_today) and rails_savings_behind(g, p_today) >= 100
    order by g.auto_tried_on nulls first limit greatest(1, least(coalesce(p_limit, 20), 100)) for update skip locked
  ), claimed as (
    update rails_savings_goals g set auto_tried_on = p_today from pick where g.id = pick.id returning g.*
  )
  select c.id, c.partner_id, c.customer_id, rails_savings_behind(c, p_today) from claimed c;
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
        'kind', g.kind, 'keep', case when g.keep is null then null else to_char(g.keep, 'FM999999999990.00') end, 'auto', g.auto) as j,
        case when g.status = 'saving' then 0 else 1 end as o, g.release_on as d
      from rails_savings_goals g
      where g.partner_id = p_partner and g.customer_id = p_customer and (g.status = 'saving' or (g.released_at > now() - interval '30 days' and g.saved > 0))
      order by 2, 3 limit 20) x), '[]'::jsonb))
$$;

revoke all on function public.rails_savings_set_auto(uuid, uuid, uuid, boolean) from public, anon, authenticated;
revoke all on function public.rails_savings_behind(public.rails_savings_goals, date) from public, anon, authenticated;
revoke all on function public.rails_savings_auto_due(date, int) from public, anon, authenticated;
grant execute on function public.rails_savings_set_auto(uuid, uuid, uuid, boolean), public.rails_savings_behind(public.rails_savings_goals, date), public.rails_savings_auto_due(date, int) to service_role;