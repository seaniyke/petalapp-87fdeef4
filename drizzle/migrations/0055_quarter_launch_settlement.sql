-- One call settles the launch fee: check the exact ledger balance, take the fee once, mark the business paid.
-- Doing it here rather than in three separate requests means a double tap or a retry can never leave a
-- business charged without being marked, or marked without being charged.
create or replace function public.settle_quarter_launch(p_partner uuid, p_fee numeric)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_paid timestamptz;
  v_bal numeric;
  v_ref text := 'launch:' || p_partner::text;
begin
  -- The business's own row is locked for the length of this call, so two simultaneous payments wait for each other
  -- instead of both deciding the fee is still unpaid.
  select launch_paid_at into v_paid from public.rails_partners where id = p_partner for update;
  if not found then return jsonb_build_object('status', 'not_found'); end if;
  if v_paid is not null then return jsonb_build_object('status', 'already', 'paid_at', v_paid); end if;

  -- The exact ledger balance, read here so a failed balance lookup can never let a charge through.
  select coalesce(sum(amount_usd), 0) into v_bal from public.rails_partner_credits where partner_id = p_partner;
  if v_bal < p_fee then return jsonb_build_object('status', 'insufficient', 'balance', v_bal);
  end if;

  begin
    insert into public.rails_partner_credits (partner_id, amount_usd, kind, ref, details)
    values (p_partner, -p_fee, 'launch', v_ref, jsonb_build_object('fee_usd', p_fee));
  exception when unique_violation then
    -- The fee was already taken by an earlier call that never got as far as marking the business: mark it now,
    -- without a second debit and without a refund.
    update public.rails_partners set launch_paid_at = now(), updated_at = now() where id = p_partner and launch_paid_at is null;
    select launch_paid_at into v_paid from public.rails_partners where id = p_partner;
    return jsonb_build_object('status', 'already', 'paid_at', v_paid);
  end;

  update public.rails_partners set launch_paid_at = now(), updated_at = now() where id = p_partner;
  select launch_paid_at into v_paid from public.rails_partners where id = p_partner;
  return jsonb_build_object('status', 'paid', 'paid_at', v_paid);
end;
$$;

comment on function public.settle_quarter_launch(uuid, numeric) is 'Take the one lifetime launch fee from a business''s credit and mark it paid, in one call: the exact ledger balance is checked before the debit, and a replay returns the earlier result instead of charging or refunding again.';

-- Quarter's own server only: a business must not be able to settle its own fee.
revoke execute on function public.settle_quarter_launch(uuid, numeric) from public, anon, authenticated;
grant execute on function public.settle_quarter_launch(uuid, numeric) to service_role;