alter table public.rails_savings_goals add column if not exists break_at timestamptz;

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
  update rails_savings_goals set break_state = 'claimed', break_fee = p_fee, break_tx = null, break_at = now() where id = p_goal;
  return jsonb_build_object('ok', true, 'saved', g.saved, 'fee', p_fee);
end $$;

-- A fee that was really taken always opens the goal, whatever else happened to the claim meanwhile. A fee that was
-- not taken only puts back a claim that is still standing.
create or replace function public.rails_savings_break_close(p_partner uuid, p_goal uuid, p_taken boolean, p_tx uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare g rails_savings_goals;
begin
  select * into g from rails_savings_goals where id = p_goal and partner_id = p_partner;
  if not found then return jsonb_build_object('ok', false, 'error', 'no_such_goal'); end if;
  perform pg_advisory_xact_lock(hashtextextended(g.customer_id::text, 7430));
  select * into g from rails_savings_goals where id = p_goal for update;
  if p_taken then
    if g.status = 'saving' then
      update rails_savings_goals set status = 'released', released_at = now(), break_state = 'done', break_tx = coalesce(p_tx, break_tx) where id = p_goal;
    end if;
    return jsonb_build_object('ok', true, 'amount', g.saved, 'fee', g.break_fee, 'locked', rails_savings_locked(g.customer_id));
  end if;
  if g.break_state = 'claimed' and (p_tx is null or g.break_tx is null or g.break_tx = p_tx) then
    update rails_savings_goals set break_state = null, break_fee = null, break_tx = null, break_at = null where id = p_goal;
  end if;
  return jsonb_build_object('ok', false, 'error', 'fee_not_taken');
end $$;