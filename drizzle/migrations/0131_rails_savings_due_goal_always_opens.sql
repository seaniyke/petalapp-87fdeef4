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
  update rails_savings_goals set status = 'released', released_at = now() where id = p_goal;
  return jsonb_build_object('ok', true, 'amount', g.saved, 'locked', rails_savings_locked(p_customer));
end $$;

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