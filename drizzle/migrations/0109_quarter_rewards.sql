-- ───────── Quarter Rewards: pool, cashback, referrals, customer rewards balance ─────────
ALTER TABLE public.rails_customers ADD COLUMN IF NOT EXISTS referral_code text;
ALTER TABLE public.rails_customers ADD CONSTRAINT rails_customers_referral_code_shape CHECK (referral_code IS NULL OR referral_code ~ '^[A-Z0-9]{6,10}$');
CREATE UNIQUE INDEX rails_customers_referral_code_key ON public.rails_customers (partner_id, referral_code) WHERE referral_code IS NOT NULL;
ALTER TABLE public.rails_signups ADD COLUMN IF NOT EXISTS referral_code text;

CREATE TABLE public.rails_reward_programs (
  partner_id uuid PRIMARY KEY REFERENCES public.rails_partners(id) ON DELETE CASCADE,
  enabled boolean NOT NULL DEFAULT false,
  cashback jsonb NOT NULL DEFAULT '{}'::jsonb,
  referral jsonb NOT NULL DEFAULT '{}'::jsonb,
  min_redeem numeric NOT NULL DEFAULT 100 CHECK (min_redeem >= 0),
  low_alert numeric NOT NULL DEFAULT 2000 CHECK (low_alert >= 0),
  alerted_for text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.rails_reward_programs TO service_role;
ALTER TABLE public.rails_reward_programs ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.rails_reward_fundings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id uuid NOT NULL REFERENCES public.rails_partners(id) ON DELETE CASCADE,
  source text NOT NULL CHECK (source IN ('earnings', 'transfer')),
  amount numeric NOT NULL CHECK (amount > 0),
  fee numeric NOT NULL DEFAULT 0 CHECK (fee >= 0),
  net numeric NOT NULL CHECK (net > 0),
  status text NOT NULL DEFAULT 'provisioning' CHECK (status IN ('provisioning', 'pending', 'settled', 'review', 'unknown', 'failed')),
  idempotency_key text NOT NULL,
  provider_account_id text UNIQUE,
  account_number text,
  account_name text,
  expires_at timestamptz,
  session_id text UNIQUE,
  paid_amount numeric,
  paid_at timestamptz,
  review_reason text,
  dismissed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (partner_id, idempotency_key),
  CHECK (net = amount - fee)
);
CREATE INDEX rails_reward_fundings_partner_idx ON public.rails_reward_fundings (partner_id, created_at DESC);
CREATE INDEX rails_reward_fundings_open_idx ON public.rails_reward_fundings (status, updated_at) WHERE status = 'pending';
GRANT ALL ON public.rails_reward_fundings TO service_role;
ALTER TABLE public.rails_reward_fundings ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.rails_referrals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id uuid NOT NULL REFERENCES public.rails_partners(id) ON DELETE CASCADE,
  referrer_id uuid NOT NULL REFERENCES public.rails_customers(id) ON DELETE CASCADE,
  friend_id uuid NOT NULL UNIQUE REFERENCES public.rails_customers(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'rewarded')),
  qualified_tx uuid,
  rewarded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (referrer_id <> friend_id)
);
CREATE INDEX rails_referrals_referrer_idx ON public.rails_referrals (referrer_id, created_at DESC);
CREATE INDEX rails_referrals_partner_idx ON public.rails_referrals (partner_id, status);
GRANT ALL ON public.rails_referrals TO service_role;
ALTER TABLE public.rails_referrals ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.rails_reward_redemptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id uuid NOT NULL REFERENCES public.rails_partners(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES public.rails_customers(id) ON DELETE CASCADE,
  amount numeric NOT NULL CHECK (amount > 0),
  destination text NOT NULL CHECK (destination IN ('wallet', 'account')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'successful', 'failed')),
  send text NOT NULL DEFAULT 'queued' CHECK (send IN ('queued', 'claimed', 'answered')),
  idempotency_key text NOT NULL,
  checked_at timestamptz,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (partner_id, idempotency_key)
);
CREATE INDEX rails_reward_redemptions_customer_idx ON public.rails_reward_redemptions (customer_id, created_at DESC);
CREATE INDEX rails_reward_redemptions_open_idx ON public.rails_reward_redemptions (status, updated_at) WHERE status = 'pending';
CREATE INDEX rails_reward_redemptions_partner_idx ON public.rails_reward_redemptions (partner_id);
GRANT ALL ON public.rails_reward_redemptions TO service_role;
ALTER TABLE public.rails_reward_redemptions ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.rails_reward_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id uuid NOT NULL REFERENCES public.rails_partners(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES public.rails_customers(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('cashback', 'referral', 'welcome')),
  amount numeric NOT NULL CHECK (amount > 0),
  status text NOT NULL DEFAULT 'earned' CHECK (status IN ('earned', 'redeemed', 'reversed')),
  available_at timestamptz NOT NULL DEFAULT now(),
  tx_id uuid REFERENCES public.rails_transactions(id) ON DELETE SET NULL,
  referral_id uuid REFERENCES public.rails_referrals(id) ON DELETE SET NULL,
  redemption_id uuid REFERENCES public.rails_reward_redemptions(id) ON DELETE SET NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX rails_reward_entries_cashback_once ON public.rails_reward_entries (tx_id) WHERE kind = 'cashback' AND tx_id IS NOT NULL;
CREATE UNIQUE INDEX rails_reward_entries_referral_once ON public.rails_reward_entries (referral_id, kind) WHERE referral_id IS NOT NULL AND status <> 'reversed';
CREATE INDEX rails_reward_entries_customer_idx ON public.rails_reward_entries (customer_id, created_at DESC);
CREATE INDEX rails_reward_entries_partner_idx ON public.rails_reward_entries (partner_id, created_at DESC);
CREATE INDEX rails_reward_entries_tx_idx ON public.rails_reward_entries (tx_id) WHERE tx_id IS NOT NULL;
CREATE INDEX rails_reward_entries_redemption_idx ON public.rails_reward_entries (redemption_id) WHERE redemption_id IS NOT NULL;
GRANT ALL ON public.rails_reward_entries TO service_role;
ALTER TABLE public.rails_reward_entries ENABLE ROW LEVEL SECURITY;

-- The pool: what was put in (after Quarter's fee) less every reward that still stands. Never stored, always worked out.
CREATE FUNCTION public.rails_reward_pool(p_partner uuid)
RETURNS TABLE(funded numeric, given numeric, balance numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT f.v, g.v, f.v - g.v
  FROM (SELECT coalesce(sum(net), 0) AS v FROM rails_reward_fundings WHERE partner_id = p_partner AND status = 'settled') f,
       (SELECT coalesce(sum(amount), 0) AS v FROM rails_reward_entries WHERE partner_id = p_partner AND status <> 'reversed') g
$$;

-- Earnings moved into the pool are no longer there to cash out.
CREATE OR REPLACE FUNCTION public.rails_partner_wallet(p_partner uuid)
 RETURNS TABLE(currency text, earned numeric, paid_out numeric, pending numeric, available numeric)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  WITH e AS (
    SELECT t.currency, sum(public.rails_tx_fee_earned(t) + public.rails_tx_commission_earned(t)) AS earned
    FROM rails_transactions t
    WHERE t.partner_id = p_partner AND t.status = 'successful'
    GROUP BY t.currency
  ), o AS (
    SELECT y.currency,
           coalesce(sum(y.amount + y.fee) FILTER (WHERE y.status = 'successful'), 0) AS paid,
           coalesce(sum(y.amount + y.fee) FILTER (WHERE y.status = 'pending'), 0) AS pending
    FROM rails_partner_payouts y
    WHERE y.partner_id = p_partner
    GROUP BY y.currency
  ), eo AS (
    SELECT coalesce(e.currency, o.currency) AS currency, coalesce(e.earned, 0) AS earned, coalesce(o.paid, 0) AS paid, coalesce(o.pending, 0) AS pending
    FROM e FULL JOIN o ON o.currency = e.currency
  ), r AS (
    SELECT 'ngn'::text AS currency, sum(f.amount) AS moved
    FROM rails_reward_fundings f
    WHERE f.partner_id = p_partner AND f.source = 'earnings' AND f.status = 'settled'
    HAVING sum(f.amount) > 0
  )
  SELECT coalesce(eo.currency, r.currency),
         coalesce(eo.earned, 0), coalesce(eo.paid, 0) + coalesce(r.moved, 0), coalesce(eo.pending, 0),
         coalesce(eo.earned, 0) - coalesce(eo.paid, 0) - coalesce(eo.pending, 0) - coalesce(r.moved, 0)
  FROM eo FULL JOIN r ON r.currency = eo.currency
$function$;

-- Moves earnings into the pool: under the same lock a cash-out takes, never more than is available, once per key.
CREATE FUNCTION public.rails_reward_fund_from_earnings(p_partner uuid, p_amount numeric, p_key text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_p rails_partners; v_row rails_reward_fundings; v_avail numeric;
BEGIN
  SELECT * INTO v_p FROM rails_partners WHERE id = p_partner FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error', 'partner_not_found'); END IF;
  SELECT * INTO v_row FROM rails_reward_fundings WHERE partner_id = p_partner AND idempotency_key = p_key;
  IF FOUND THEN RETURN jsonb_build_object('funding', to_jsonb(v_row), 'replayed', true); END IF;
  IF p_amount IS NULL OR p_amount <= 0 OR p_amount <> trunc(p_amount, 2) OR p_key IS NULL OR length(p_key) < 8 THEN
    RETURN jsonb_build_object('error', 'invalid_request');
  END IF;
  IF v_p.status <> 'active' THEN RETURN jsonb_build_object('error', 'not_live'); END IF;
  SELECT w.available INTO v_avail FROM rails_partner_wallet(p_partner) w WHERE w.currency = 'ngn';
  v_avail := coalesce(v_avail, 0);
  IF v_avail < p_amount THEN RETURN jsonb_build_object('error', 'insufficient_earnings', 'available', v_avail); END IF;
  INSERT INTO rails_reward_fundings (partner_id, source, amount, fee, net, status, idempotency_key, paid_amount, paid_at)
  VALUES (p_partner, 'earnings', p_amount, 0, p_amount, 'settled', p_key, p_amount, now())
  RETURNING * INTO v_row;
  RETURN jsonb_build_object('funding', to_jsonb(v_row), 'replayed', false);
END $$;

-- A bank transfer adds to the pool once, only from the bank's own record of that exact payment.
CREATE FUNCTION public.rails_reward_confirm_funding(p_funding uuid, p_session text, p_amount numeric, p_paid_at timestamptz)
RETURNS rails_reward_fundings LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE f rails_reward_fundings;
BEGIN
  SELECT * INTO f FROM rails_reward_fundings WHERE id = p_funding FOR UPDATE;
  IF NOT FOUND OR f.source <> 'transfer' THEN RAISE EXCEPTION 'funding_not_found'; END IF;
  IF f.status IN ('settled', 'review') THEN
    IF f.session_id IS DISTINCT FROM p_session AND f.review_reason IS NULL THEN
      UPDATE rails_reward_fundings SET review_reason = 'additional_payment', updated_at = now() WHERE id = f.id RETURNING * INTO f;
    END IF;
    RETURN f;
  END IF;
  IF p_amount IS NULL OR p_amount <> f.amount THEN
    UPDATE rails_reward_fundings SET status = 'review', review_reason = 'amount_mismatch', session_id = p_session, paid_amount = p_amount, paid_at = p_paid_at, updated_at = now()
      WHERE id = f.id RETURNING * INTO f;
    RETURN f;
  END IF;
  UPDATE rails_reward_fundings SET status = 'settled', session_id = p_session, paid_amount = p_amount, paid_at = p_paid_at, updated_at = now()
    WHERE id = f.id RETURNING * INTO f;
  -- Quarter's fee on the deposit is one ledger row, all the platform's.
  INSERT INTO rails_transactions (partner_id, customer_id, kind, provider, provider_ref, idempotency_key, currency, amount, fee, partner_share, platform_share, status, details)
  VALUES (f.partner_id, NULL, 'reward_deposit', 'safehaven', p_session, 'reward-deposit-' || f.id::text, 'ngn', f.amount, f.fee, 0, f.fee, 'successful',
          jsonb_build_object('fee_collection', 'collected', 'funding_id', f.id, 'added_to_pool', f.net))
  ON CONFLICT (partner_id, idempotency_key) DO NOTHING;
  RETURN f;
END $$;

-- Gives what a successful payment earns: cashback, and the invite reward when it is the friend's qualifying payment.
-- Every reward is taken from the pool in the same step; a pool that cannot cover one gives nothing.
CREATE FUNCTION public.rails_reward_award(t rails_transactions, prog rails_reward_programs)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  v_c rails_customers; v_from rails_customers; v_ref rails_referrals;
  v_group text; v_cb jsonb := prog.cashback; v_rf jsonb := prog.referral; v_rule jsonb;
  v_mode text; v_value numeric; v_amount numeric := 0; v_earned numeric; v_cap numeric; v_used numeric; v_boost numeric;
  v_balance numeric; v_a numeric; v_b numeric; v_count int;
  v_month timestamptz := date_trunc('month', now() AT TIME ZONE 'Africa/Lagos') AT TIME ZONE 'Africa/Lagos';
BEGIN
  v_group := CASE t.kind WHEN 'vas_airtime' THEN 'airtime' WHEN 'vas_data' THEN 'data' WHEN 'vas_cable_tv' THEN 'bills' WHEN 'vas_utility' THEN 'bills'
                         WHEN 'bank_transfer' THEN 'transfers' WHEN 'wallet_transfer' THEN 'transfers' WHEN 'card_purchase' THEN 'cards' END;
  IF v_group IS NULL THEN RETURN; END IF;
  SELECT * INTO v_c FROM rails_customers WHERE id = t.customer_id AND partner_id = t.partner_id;
  IF NOT FOUND OR v_c.pooled OR v_c.held_at IS NOT NULL THEN RETURN; END IF;

  -- Cashback, once per payment.
  IF coalesce((v_cb->>'on')::boolean, false)
     AND NOT EXISTS (SELECT 1 FROM rails_reward_entries WHERE tx_id = t.id AND kind = 'cashback')
     AND (v_cb->>'starts_at' IS NULL OR now() >= (v_cb->>'starts_at')::timestamptz)
     AND (v_cb->>'ends_at' IS NULL OR now() < (v_cb->>'ends_at')::timestamptz)
     AND v_c.kyc_level >= coalesce((v_cb->>'min_level')::int, 0)
     AND t.amount >= coalesce((v_cb->>'min_payment')::numeric, 0) THEN
    v_rule := v_cb->'rules'->v_group;
    v_mode := v_rule->>'mode';
    v_value := coalesce((v_rule->>'value')::numeric, 0);
    v_earned := public.rails_tx_fee_earned(t) + public.rails_tx_commission_earned(t);
    v_amount := CASE v_mode WHEN 'flat' THEN v_value WHEN 'percent' THEN t.amount * v_value / 100 WHEN 'share' THEN v_earned * v_value / 100 ELSE 0 END;
    v_boost := coalesce((v_cb->>'first_boost')::numeric, 1);
    IF v_amount > 0 AND v_boost > 1 AND NOT EXISTS (SELECT 1 FROM rails_reward_entries WHERE customer_id = v_c.id AND kind = 'cashback' AND status <> 'reversed') THEN
      v_amount := v_amount * v_boost;
    END IF;
    -- A share of what the business earned can never be more than it earned.
    IF v_mode = 'share' THEN v_amount := least(v_amount, v_earned); END IF;
    v_cap := (v_cb->>'max_per_payment')::numeric;
    IF v_cap IS NOT NULL THEN v_amount := least(v_amount, v_cap); END IF;
    v_cap := (v_cb->>'monthly_cap')::numeric;
    IF v_cap IS NOT NULL AND v_amount > 0 THEN
      SELECT coalesce(sum(amount), 0) INTO v_used FROM rails_reward_entries
        WHERE customer_id = v_c.id AND kind = 'cashback' AND status <> 'reversed' AND created_at >= v_month;
      v_amount := least(v_amount, v_cap - v_used);
    END IF;
    v_amount := trunc(v_amount, 2);
    IF v_amount >= 0.01 THEN
      PERFORM pg_advisory_xact_lock(hashtextextended(t.partner_id::text, 7410));
      SELECT p.balance INTO v_balance FROM rails_reward_pool(t.partner_id) p;
      IF v_balance >= v_amount THEN
        INSERT INTO rails_reward_entries (partner_id, customer_id, kind, amount, tx_id, details)
        VALUES (t.partner_id, v_c.id, 'cashback', v_amount, t.id, jsonb_build_object('group', v_group, 'payment', t.amount, 'reference', t.provider_ref))
        ON CONFLICT DO NOTHING;
      END IF;
    END IF;
  END IF;

  -- The invite reward: the friend's first payment that meets the milestone pays both sides, or neither.
  IF coalesce((v_rf->>'on')::boolean, false) THEN
    SELECT * INTO v_ref FROM rails_referrals WHERE friend_id = v_c.id AND partner_id = t.partner_id AND status = 'waiting' FOR UPDATE;
    IF FOUND
       AND t.amount >= coalesce((v_rf->>'min_payment')::numeric, 0)
       AND v_c.safehaven_account_number IS NOT NULL
       AND v_c.kyc_level >= greatest(coalesce((v_rf->>'min_level')::int, 1), 1) THEN
      SELECT * INTO v_from FROM rails_customers WHERE id = v_ref.referrer_id AND partner_id = t.partner_id;
      IF FOUND AND NOT v_from.pooled AND v_from.held_at IS NULL THEN
        SELECT count(*) INTO v_count FROM rails_referrals WHERE referrer_id = v_from.id AND status = 'rewarded' AND rewarded_at >= v_month;
        v_a := trunc(coalesce((v_rf->>'referrer')::numeric, 0), 2);
        v_b := trunc(coalesce((v_rf->>'friend')::numeric, 0), 2);
        IF v_count < coalesce((v_rf->>'monthly_limit')::int, 20) AND v_a + v_b > 0 THEN
          PERFORM pg_advisory_xact_lock(hashtextextended(t.partner_id::text, 7410));
          SELECT p.balance INTO v_balance FROM rails_reward_pool(t.partner_id) p;
          IF v_balance >= v_a + v_b THEN
            IF v_a > 0 THEN
              INSERT INTO rails_reward_entries (partner_id, customer_id, kind, amount, tx_id, referral_id, available_at, details)
              VALUES (t.partner_id, v_from.id, 'referral', v_a, t.id, v_ref.id, now() + make_interval(hours => coalesce((v_rf->>'hold_hours')::int, 24)), jsonb_build_object('friend', v_c.first_name));
            END IF;
            IF v_b > 0 THEN
              INSERT INTO rails_reward_entries (partner_id, customer_id, kind, amount, tx_id, referral_id, available_at, details)
              VALUES (t.partner_id, v_c.id, 'welcome', v_b, t.id, v_ref.id, now() + make_interval(hours => coalesce((v_rf->>'hold_hours')::int, 24)), jsonb_build_object('from', v_from.first_name));
            END IF;
            UPDATE rails_referrals SET status = 'rewarded', qualified_tx = t.id, rewarded_at = now() WHERE id = v_ref.id;
          END IF;
        END IF;
      END IF;
    END IF;
  END IF;
END $$;

-- A payment that stops being successful takes back the rewards it earned that were not yet moved to a balance.
CREATE FUNCTION public.rails_reward_reverse_tx(p_tx uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  UPDATE rails_reward_entries SET status = 'reversed' WHERE tx_id = p_tx AND status = 'earned';
  UPDATE rails_referrals r SET status = 'waiting', qualified_tx = NULL, rewarded_at = NULL
    WHERE r.qualified_tx = p_tx AND r.status = 'rewarded'
      AND NOT EXISTS (SELECT 1 FROM rails_reward_entries e WHERE e.referral_id = r.id AND e.status <> 'reversed');
END $$;

-- A reward is a courtesy on top of a payment: nothing here may ever fail or hold up the payment itself.
CREATE FUNCTION public.rails_reward_on_tx()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_prog rails_reward_programs;
BEGIN
  IF NEW.customer_id IS NULL OR NEW.currency <> 'ngn' THEN RETURN NULL; END IF;
  IF TG_OP = 'UPDATE' AND NEW.status IS NOT DISTINCT FROM OLD.status AND NEW.details IS NOT DISTINCT FROM OLD.details THEN RETURN NULL; END IF;
  BEGIN
    IF TG_OP = 'UPDATE' AND OLD.status = 'successful' AND NEW.status <> 'successful' THEN
      PERFORM public.rails_reward_reverse_tx(NEW.id);
      RETURN NULL;
    END IF;
    IF NEW.status <> 'successful' THEN RETURN NULL; END IF;
    SELECT * INTO v_prog FROM rails_reward_programs WHERE partner_id = NEW.partner_id AND enabled;
    IF NOT FOUND THEN RETURN NULL; END IF;
    PERFORM public.rails_reward_award(NEW, v_prog);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'reward skipped for payment %: %', NEW.id, SQLERRM;
  END;
  RETURN NULL;
END $$;
CREATE TRIGGER rails_reward_on_tx AFTER INSERT OR UPDATE ON public.rails_transactions FOR EACH ROW EXECUTE FUNCTION public.rails_reward_on_tx();

-- What a customer holds: waiting (not yet available), available, and everything earned or moved so far.
CREATE FUNCTION public.rails_reward_balance(p_customer uuid)
RETURNS TABLE(waiting numeric, available numeric, earned numeric, moved numeric, moving numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT coalesce(sum(e.amount) FILTER (WHERE e.status = 'earned' AND e.available_at > now()), 0),
         coalesce(sum(e.amount) FILTER (WHERE e.status = 'earned' AND e.available_at <= now()), 0),
         coalesce(sum(e.amount) FILTER (WHERE e.status <> 'reversed'), 0),
         coalesce(sum(e.amount) FILTER (WHERE e.status = 'redeemed' AND r.status = 'successful'), 0),
         coalesce(sum(e.amount) FILTER (WHERE e.status = 'redeemed' AND r.status = 'pending'), 0)
  FROM rails_reward_entries e LEFT JOIN rails_reward_redemptions r ON r.id = e.redemption_id
  WHERE e.customer_id = p_customer
$$;

-- Moves everything available into the customer's own balance. The rewards are set aside in this one step, once per
-- key; a wallet is credited here, a bank account is paid afterwards under the redemption's own reference.
CREATE FUNCTION public.rails_reward_redeem(p_partner uuid, p_customer uuid, p_key text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_c rails_customers; v_row rails_reward_redemptions; v_sum numeric; v_min numeric; v_dest text; v_cap numeric; v_used numeric;
BEGIN
  SELECT * INTO v_c FROM rails_customers WHERE id = p_customer AND partner_id = p_partner FOR UPDATE;
  IF NOT FOUND OR v_c.pooled THEN RETURN jsonb_build_object('error', 'customer_not_found'); END IF;
  SELECT * INTO v_row FROM rails_reward_redemptions WHERE partner_id = p_partner AND idempotency_key = p_key;
  IF FOUND THEN
    IF v_row.customer_id <> p_customer THEN RETURN jsonb_build_object('error', 'idempotency_conflict'); END IF;
    RETURN jsonb_build_object('redemption', to_jsonb(v_row), 'replayed', true);
  END IF;
  IF p_key IS NULL OR length(p_key) < 8 THEN RETURN jsonb_build_object('error', 'invalid_request'); END IF;
  IF v_c.held_at IS NOT NULL THEN RETURN jsonb_build_object('error', 'customer_held'); END IF;
  SELECT * INTO v_row FROM rails_reward_redemptions WHERE customer_id = p_customer AND status = 'pending' ORDER BY created_at DESC LIMIT 1;
  IF FOUND THEN RETURN jsonb_build_object('error', 'in_progress', 'redemption', to_jsonb(v_row)); END IF;
  v_dest := CASE WHEN v_c.safehaven_account_number IS NOT NULL THEN 'account' WHEN v_c.account_type = 'individual' THEN 'wallet' END;
  IF v_dest IS NULL THEN RETURN jsonb_build_object('error', 'no_balance_to_move_to'); END IF;
  SELECT coalesce(sum(amount), 0) INTO v_sum FROM (
    SELECT amount FROM rails_reward_entries WHERE customer_id = p_customer AND status = 'earned' AND available_at <= now() AND redemption_id IS NULL FOR UPDATE
  ) s;
  SELECT coalesce((SELECT min_redeem FROM rails_reward_programs WHERE partner_id = p_partner), 100) INTO v_min;
  IF v_sum <= 0 OR v_sum < v_min THEN RETURN jsonb_build_object('error', 'below_minimum', 'available', v_sum, 'minimum', v_min); END IF;
  IF v_dest = 'wallet' THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(p_customer::text, 4212));
    SELECT least(coalesce((r.rule->>'max_balance_ngn')::numeric, 100000), 100000) INTO v_cap FROM rails_level_rules r WHERE r.level = 0;
    v_cap := coalesce(v_cap, 100000);
    v_used := public.rails_wallet_committed(p_customer);
    IF v_used + v_sum > v_cap THEN RETURN jsonb_build_object('error', 'wallet_limit', 'room', greatest(v_cap - v_used, 0)); END IF;
  END IF;
  INSERT INTO rails_reward_redemptions (partner_id, customer_id, amount, destination, status, send, idempotency_key)
  VALUES (p_partner, p_customer, v_sum, v_dest, CASE WHEN v_dest = 'wallet' THEN 'successful' ELSE 'pending' END, CASE WHEN v_dest = 'wallet' THEN 'answered' ELSE 'queued' END, p_key)
  RETURNING * INTO v_row;
  UPDATE rails_reward_entries SET status = 'redeemed', redemption_id = v_row.id
    WHERE customer_id = p_customer AND status = 'earned' AND available_at <= now() AND redemption_id IS NULL;
  IF v_dest = 'wallet' THEN
    INSERT INTO rails_transactions (partner_id, customer_id, kind, provider, idempotency_key, currency, amount, fee, partner_share, platform_share, status, details)
    VALUES (p_partner, p_customer, 'wallet_receipt', 'rails', 'reward-' || v_row.id::text, 'ngn', v_sum, 0, 0, 0, 'successful',
            jsonb_build_object('funding', 'wallet', 'source', 'rewards', 'narration', 'Rewards', 'redemption_id', v_row.id));
  END IF;
  RETURN jsonb_build_object('redemption', to_jsonb(v_row), 'replayed', false);
END $$;

-- Ends a move to a bank account once: paid, or not sent (the rewards are the customer's again).
CREATE FUNCTION public.rails_reward_close_redemption(p_id uuid, p_status text, p_details jsonb DEFAULT '{}'::jsonb)
RETURNS rails_reward_redemptions LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_row rails_reward_redemptions;
BEGIN
  IF p_status NOT IN ('successful', 'failed') THEN RAISE EXCEPTION 'invalid_status'; END IF;
  UPDATE rails_reward_redemptions SET status = p_status, send = 'answered', details = details || coalesce(p_details, '{}'::jsonb), updated_at = now()
    WHERE id = p_id AND status = 'pending' RETURNING * INTO v_row;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF p_status = 'failed' THEN
    UPDATE rails_reward_entries SET status = 'earned', redemption_id = NULL WHERE redemption_id = p_id AND status = 'redeemed';
  END IF;
  RETURN v_row;
END $$;

-- A customer's invite code, made once.
CREATE FUNCTION public.rails_referral_code(p_partner uuid, p_customer uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_code text; v_try text; v_i int; v_n int; v_abc text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
BEGIN
  SELECT referral_code INTO v_code FROM rails_customers WHERE id = p_customer AND partner_id = p_partner AND NOT pooled;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF v_code IS NOT NULL THEN RETURN v_code; END IF;
  FOR v_n IN 1..8 LOOP
    v_try := '';
    FOR v_i IN 1..7 LOOP v_try := v_try || substr(v_abc, 1 + floor(random() * length(v_abc))::int, 1); END LOOP;
    BEGIN
      UPDATE rails_customers SET referral_code = v_try WHERE id = p_customer AND referral_code IS NULL;
      SELECT referral_code INTO v_code FROM rails_customers WHERE id = p_customer;
      RETURN v_code;
    EXCEPTION WHEN unique_violation THEN NULL;
    END;
  END LOOP;
  RETURN NULL;
END $$;

-- Records who invited a new customer: once, never themselves, never someone sharing their email or phone.
CREATE FUNCTION public.rails_referral_attach(p_partner uuid, p_friend uuid, p_code text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_from rails_customers; v_friend rails_customers; v_code text := upper(btrim(coalesce(p_code, '')));
BEGIN
  IF v_code !~ '^[A-Z0-9]{6,10}$' THEN RETURN jsonb_build_object('ok', false, 'reason', 'unknown_code'); END IF;
  SELECT * INTO v_from FROM rails_customers WHERE partner_id = p_partner AND referral_code = v_code AND NOT pooled;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'unknown_code'); END IF;
  SELECT * INTO v_friend FROM rails_customers WHERE id = p_friend AND partner_id = p_partner AND NOT pooled;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'customer_not_found'); END IF;
  IF v_from.id = v_friend.id OR lower(v_from.email) = lower(v_friend.email)
     OR (length(regexp_replace(v_friend.phone, '\D', '', 'g')) >= 10 AND right(regexp_replace(v_from.phone, '\D', '', 'g'), 10) = right(regexp_replace(v_friend.phone, '\D', '', 'g'), 10)) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'own_code');
  END IF;
  -- Only a customer who has not paid for anything yet can be someone's invited friend.
  IF EXISTS (SELECT 1 FROM rails_transactions WHERE customer_id = v_friend.id AND status = 'successful' AND kind IN ('vas_airtime','vas_data','vas_cable_tv','vas_utility','bank_transfer','wallet_transfer','card_purchase')) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_new');
  END IF;
  INSERT INTO rails_referrals (partner_id, referrer_id, friend_id) VALUES (p_partner, v_from.id, v_friend.id) ON CONFLICT (friend_id) DO NOTHING;
  RETURN jsonb_build_object('ok', true);
END $$;

-- The business's view of its programme in figures.
CREATE FUNCTION public.rails_reward_stats(p_partner uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT jsonb_build_object(
    'funded', p.funded, 'given', p.given, 'balance', p.balance,
    'cashback', (SELECT coalesce(sum(amount), 0) FROM rails_reward_entries WHERE partner_id = p_partner AND kind = 'cashback' AND status <> 'reversed'),
    'referral', (SELECT coalesce(sum(amount), 0) FROM rails_reward_entries WHERE partner_id = p_partner AND kind <> 'cashback' AND status <> 'reversed'),
    'moved', (SELECT coalesce(sum(amount), 0) FROM rails_reward_redemptions WHERE partner_id = p_partner AND status = 'successful'),
    'customers', (SELECT count(DISTINCT customer_id) FROM rails_reward_entries WHERE partner_id = p_partner AND status <> 'reversed'),
    'invited', (SELECT count(*) FROM rails_referrals WHERE partner_id = p_partner),
    'joined', (SELECT count(*) FROM rails_referrals WHERE partner_id = p_partner AND status = 'rewarded'),
    'fee_paid', (SELECT coalesce(sum(fee), 0) FROM rails_reward_fundings WHERE partner_id = p_partner AND status = 'settled'),
    'from_earnings', (SELECT coalesce(sum(amount), 0) FROM rails_reward_fundings WHERE partner_id = p_partner AND status = 'settled' AND source = 'earnings'))
  FROM rails_reward_pool(p_partner) p
$$;

REVOKE ALL ON FUNCTION public.rails_reward_pool(uuid), public.rails_reward_fund_from_earnings(uuid, numeric, text),
  public.rails_reward_confirm_funding(uuid, text, numeric, timestamptz), public.rails_reward_award(public.rails_transactions, public.rails_reward_programs),
  public.rails_reward_reverse_tx(uuid), public.rails_reward_on_tx(), public.rails_reward_balance(uuid), public.rails_reward_redeem(uuid, uuid, text),
  public.rails_reward_close_redemption(uuid, text, jsonb), public.rails_referral_code(uuid, uuid), public.rails_referral_attach(uuid, uuid, text),
  public.rails_reward_stats(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rails_reward_pool(uuid), public.rails_reward_fund_from_earnings(uuid, numeric, text),
  public.rails_reward_confirm_funding(uuid, text, numeric, timestamptz), public.rails_reward_balance(uuid), public.rails_reward_redeem(uuid, uuid, text),
  public.rails_reward_close_redemption(uuid, text, jsonb), public.rails_referral_code(uuid, uuid), public.rails_referral_attach(uuid, uuid, text),
  public.rails_reward_stats(uuid) TO service_role;