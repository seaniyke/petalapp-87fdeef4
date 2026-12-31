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
  if exists (select 1 from rails_transactions where customer_id = p_customer and status = 'pending' and created_at > now() - interval '2 minutes') then
    return jsonb_build_object('ok', false, 'error', 'payment_in_flight');
  end if;
  v_locked := rails_savings_locked(p_customer);
  select coalesce(sum(amount), 0) into v_holds from rails_savings_spends where customer_id = p_customer and created_at > now() - interval '2 minutes';
  v_free := greatest(0, p_balance - v_locked - v_holds);
  if v_free < p_amount then return jsonb_build_object('ok', false, 'error', 'not_enough', 'free', to_char(v_free, 'FM999999999990.00')); end if;
  -- Asked last, so a card is only paused for money that will really be set aside.
  if exists (select 1 from rails_cards where customer_id = p_customer and funding = 'account' and status = 'active') then
    return jsonb_build_object('ok', false, 'error', 'card_active');
  end if;
  insert into rails_savings_entries(goal_id, partner_id, customer_id, amount, idempotency_key) values (p_goal, p_partner, p_customer, p_amount, p_key);
  update rails_savings_goals set saved = saved + p_amount where id = p_goal;
  return jsonb_build_object('ok', true, 'saved', g.saved + p_amount, 'locked', v_locked + p_amount);
end $$;