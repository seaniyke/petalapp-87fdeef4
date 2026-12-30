-- ───────── Quarter Rewards, completed: crypto and dollar cashback, streaks, ongoing invite earnings, promo codes, automatic funding, card cashback, alerts ─────────
ALTER TABLE public.rails_reward_programs ADD COLUMN auto_fund_pct numeric NOT NULL DEFAULT 0 CHECK (auto_fund_pct >= 0 AND auto_fund_pct <= 100);
ALTER TABLE public.rails_reward_programs ADD COLUMN auto_fund_from timestamptz;

CREATE TABLE public.rails_reward_promos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id uuid NOT NULL REFERENCES public.rails_partners(id) ON DELETE CASCADE,
  code text NOT NULL CHECK (code ~ '^[A-Z0-9]{4,16}$'),
  amount numeric NOT NULL CHECK (amount > 0),
  max_uses integer NOT NULL CHECK (max_uses > 0),
  active boolean NOT NULL DEFAULT true,
  ends_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (partner_id, code)
);
GRANT ALL ON public.rails_reward_promos TO service_role;
ALTER TABLE public.rails_reward_promos ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.rails_reward_promo_tries (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  customer_id uuid NOT NULL REFERENCES public.rails_customers(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX rails_reward_promo_tries_customer_idx ON public.rails_reward_promo_tries (customer_id, created_at DESC);
GRANT ALL ON public.rails_reward_promo_tries TO service_role;
ALTER TABLE public.rails_reward_promo_tries ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.rails_reward_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id uuid NOT NULL REFERENCES public.rails_partners(id) ON DELETE CASCADE,
  type text NOT NULL,
  payload jsonb NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  delivered_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX rails_reward_events_due_idx ON public.rails_reward_events (next_attempt_at) WHERE delivered_at IS NULL;
CREATE INDEX rails_reward_events_partner_idx ON public.rails_reward_events (partner_id);
GRANT ALL ON public.rails_reward_events TO service_role;
ALTER TABLE public.rails_reward_events ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.rails_reward_entries DROP CONSTRAINT IF EXISTS rails_reward_entries_kind_check;
ALTER TABLE public.rails_reward_entries ADD CONSTRAINT rails_reward_entries_kind_check CHECK (kind IN ('cashback', 'referral', 'welcome', 'commission', 'streak', 'promo'));
ALTER TABLE public.rails_reward_entries ADD COLUMN source_ref text;
ALTER TABLE public.rails_reward_entries ADD COLUMN promo_id uuid REFERENCES public.rails_reward_promos(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX rails_reward_entries_commission_once ON public.rails_reward_entries (tx_id) WHERE kind = 'commission' AND tx_id IS NOT NULL;
CREATE UNIQUE INDEX rails_reward_entries_streak_once ON public.rails_reward_entries (tx_id) WHERE kind = 'streak' AND tx_id IS NOT NULL;
CREATE UNIQUE INDEX rails_reward_entries_source_once ON public.rails_reward_entries (partner_id, source_ref) WHERE source_ref IS NOT NULL;
CREATE UNIQUE INDEX rails_reward_entries_promo_once ON public.rails_reward_entries (promo_id, customer_id) WHERE promo_id IS NOT NULL;

-- Which kind of payment earns under which rule. One list for every rule below.
CREATE FUNCTION public.rails_reward_group(p_kind text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $$
  SELECT CASE p_kind WHEN 'vas_airtime' THEN 'airtime' WHEN 'vas_data' THEN 'data' WHEN 'vas_cable_tv' THEN 'bills' WHEN 'vas_utility' THEN 'bills'
                     WHEN 'bank_transfer' THEN 'transfers' WHEN 'wallet_transfer' THEN 'transfers' WHEN 'card_purchase' THEN 'cards'
                     WHEN 'crypto_buy' THEN 'crypto' WHEN 'crypto_sell' THEN 'crypto' WHEN 'usd_card_topup' THEN 'dollars' END
$$;

-- What one payment earns under a business's cashback rules, before the pool is asked.
CREATE FUNCTION public.rails_reward_cashback_amount(p_cb jsonb, p_c rails_customers, p_group text, p_amount numeric, p_earned numeric)
RETURNS numeric LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  v_rule jsonb := p_cb->'rules'->p_group; v_mode text; v_value numeric; v_amount numeric := 0; v_cap numeric; v_used numeric; v_boost numeric;
  v_month timestamptz := date_trunc('month', now() AT TIME ZONE 'Africa/Lagos') AT TIME ZONE 'Africa/Lagos';
BEGIN
  IF NOT coalesce((p_cb->>'on')::boolean, false) OR v_rule IS NULL THEN RETURN 0; END IF;
  IF (p_cb->>'starts_at' IS NOT NULL AND now() < (p_cb->>'starts_at')::timestamptz) OR (p_cb->>'ends_at' IS NOT NULL AND now() >= (p_cb->>'ends_at')::timestamptz) THEN RETURN 0; END IF;
  IF p_c.kyc_level < coalesce((p_cb->>'min_level')::int, 0) OR p_amount < coalesce((p_cb->>'min_payment')::numeric, 0) THEN RETURN 0; END IF;
  v_mode := v_rule->>'mode';
  v_value := coalesce((v_rule->>'value')::numeric, 0);
  v_amount := CASE v_mode WHEN 'flat' THEN v_value WHEN 'percent' THEN p_amount * v_value / 100 WHEN 'share' THEN p_earned * v_value / 100 ELSE 0 END;
  v_boost := coalesce((p_cb->>'first_boost')::numeric, 1);
  IF v_amount > 0 AND v_boost > 1 AND NOT EXISTS (SELECT 1 FROM rails_reward_entries WHERE customer_id = p_c.id AND kind = 'cashback' AND status <> 'reversed') THEN
    v_amount := v_amount * v_boost;
  END IF;
  -- A share of what the business earned can never be more than it earned.
  IF v_mode = 'share' THEN v_amount := least(v_amount, p_earned); END IF;
  v_cap := (p_cb->>'max_per_payment')::numeric;
  IF v_cap IS NOT NULL THEN v_amount := least(v_amount, v_cap); END IF;
  v_cap := (p_cb->>'monthly_cap')::numeric;
  IF v_cap IS NOT NULL AND v_amount > 0 THEN
    SELECT coalesce(sum(amount), 0) INTO v_used FROM rails_reward_entries
      WHERE customer_id = p_c.id AND kind = 'cashback' AND status <> 'reversed' AND created_at >= v_month;
    v_amount := least(v_amount, v_cap - v_used);
  END IF;
  RETURN greatest(trunc(v_amount, 2), 0);
END $$;

-- Gives what a successful payment earns: cashback, a streak bonus, the invite reward on the friend's qualifying
-- payment, and the inviter's share of what the business earned. Every reward is taken from the pool in the same
-- step; a pool that cannot cover one gives nothing.
CREATE OR REPLACE FUNCTION public.rails_reward_award(t rails_transactions, prog rails_reward_programs)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  v_c rails_customers; v_from rails_customers; v_ref rails_referrals; v_link rails_referrals;
  v_group text := public.rails_reward_group(t.kind); v_cb jsonb := prog.cashback; v_rf jsonb := prog.referral; v_st jsonb; v_on jsonb;
  v_amount numeric := 0; v_earned numeric; v_cap numeric; v_used numeric;
  v_balance numeric; v_a numeric; v_b numeric; v_count int; v_days int; v_start timestamptz; v_hold interval;
  v_month timestamptz := date_trunc('month', now() AT TIME ZONE 'Africa/Lagos') AT TIME ZONE 'Africa/Lagos';
BEGIN
  IF v_group IS NULL THEN RETURN; END IF;
  SELECT * INTO v_c FROM rails_customers WHERE id = t.customer_id AND partner_id = t.partner_id;
  IF NOT FOUND OR v_c.pooled OR v_c.held_at IS NOT NULL THEN RETURN; END IF;
  v_earned := public.rails_tx_fee_earned(t) + public.rails_tx_commission_earned(t);
  v_hold := make_interval(hours => coalesce((v_rf->>'hold_hours')::int, 24));

  IF coalesce((v_cb->>'on')::boolean, false) THEN
    -- Cashback, once per payment.
    IF NOT EXISTS (SELECT 1 FROM rails_reward_entries WHERE tx_id = t.id AND kind = 'cashback') THEN
      v_amount := public.rails_reward_cashback_amount(v_cb, v_c, v_group, t.amount, v_earned);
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

    -- A streak bonus: a payment on each of so many days in a row, once per run of days.
    v_st := v_cb->'streak';
    IF coalesce((v_st->>'on')::boolean, false) AND NOT EXISTS (SELECT 1 FROM rails_reward_entries WHERE tx_id = t.id AND kind = 'streak') THEN
      v_days := least(greatest(coalesce((v_st->>'days')::int, 2), 2), 30);
      v_amount := trunc(coalesce((v_st->>'bonus')::numeric, 0), 2);
      v_start := (((now() AT TIME ZONE 'Africa/Lagos')::date - (v_days - 1))::timestamp) AT TIME ZONE 'Africa/Lagos';
      IF v_amount >= 0.01 THEN
        SELECT count(DISTINCT (x.created_at AT TIME ZONE 'Africa/Lagos')::date) INTO v_count FROM rails_transactions x
          WHERE x.customer_id = v_c.id AND x.partner_id = t.partner_id AND x.status = 'successful' AND x.currency = 'ngn'
            AND public.rails_reward_group(x.kind) IS NOT NULL AND x.created_at >= v_start;
        IF v_count >= v_days THEN
          PERFORM pg_advisory_xact_lock(hashtextextended(t.partner_id::text, 7410));
          IF NOT EXISTS (SELECT 1 FROM rails_reward_entries WHERE customer_id = v_c.id AND kind = 'streak' AND status <> 'reversed' AND created_at >= v_start) THEN
            SELECT p.balance INTO v_balance FROM rails_reward_pool(t.partner_id) p;
            IF v_balance >= v_amount THEN
              INSERT INTO rails_reward_entries (partner_id, customer_id, kind, amount, tx_id, details)
              VALUES (t.partner_id, v_c.id, 'streak', v_amount, t.id, jsonb_build_object('days', v_days))
              ON CONFLICT DO NOTHING;
            END IF;
          END IF;
        END IF;
      END IF;
    END IF;
  END IF;

  IF coalesce((v_rf->>'on')::boolean, false) THEN
    -- The invite reward: the friend's first payment that meets the milestone pays both sides, or neither.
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
              VALUES (t.partner_id, v_from.id, 'referral', v_a, t.id, v_ref.id, now() + v_hold, jsonb_build_object('friend', v_c.first_name));
            END IF;
            IF v_b > 0 THEN
              INSERT INTO rails_reward_entries (partner_id, customer_id, kind, amount, tx_id, referral_id, available_at, details)
              VALUES (t.partner_id, v_c.id, 'welcome', v_b, t.id, v_ref.id, now() + v_hold, jsonb_build_object('from', v_from.first_name));
            END IF;
            UPDATE rails_referrals SET status = 'rewarded', qualified_tx = t.id, rewarded_at = now() WHERE id = v_ref.id;
          END IF;
        END IF;
      END IF;
    END IF;

    -- Ongoing invite earnings: the customer who invited gets a share of what the business earned on this payment,
    -- never more than it earned, once per payment, for as long as the business set.
    v_on := v_rf->'ongoing';
    IF coalesce((v_on->>'on')::boolean, false) AND v_earned > 0
       AND NOT EXISTS (SELECT 1 FROM rails_reward_entries WHERE tx_id = t.id AND kind = 'commission') THEN
      SELECT * INTO v_link FROM rails_referrals WHERE friend_id = v_c.id AND partner_id = t.partner_id;
      IF FOUND AND v_c.safehaven_account_number IS NOT NULL AND v_c.kyc_level >= 1
         AND ((v_on->>'months') IS NULL OR v_link.created_at + make_interval(months => (v_on->>'months')::int) > now()) THEN
        SELECT * INTO v_from FROM rails_customers WHERE id = v_link.referrer_id AND partner_id = t.partner_id;
        IF FOUND AND NOT v_from.pooled AND v_from.held_at IS NULL THEN
          v_amount := least(v_earned * least(greatest(coalesce((v_on->>'percent')::numeric, 0), 0), 50) / 100, v_earned);
          v_cap := (v_on->>'monthly_cap')::numeric;
          IF v_cap IS NOT NULL AND v_amount > 0 THEN
            SELECT coalesce(sum(amount), 0) INTO v_used FROM rails_reward_entries
              WHERE customer_id = v_from.id AND kind = 'commission' AND status <> 'reversed' AND created_at >= v_month;
            v_amount := least(v_amount, v_cap - v_used);
          END IF;
          v_amount := trunc(v_amount, 2);
          IF v_amount >= 0.01 THEN
            PERFORM pg_advisory_xact_lock(hashtextextended(t.partner_id::text, 7410));
            SELECT p.balance INTO v_balance FROM rails_reward_pool(t.partner_id) p;
            IF v_balance >= v_amount THEN
              INSERT INTO rails_reward_entries (partner_id, customer_id, kind, amount, tx_id, available_at, details)
              VALUES (t.partner_id, v_from.id, 'commission', v_amount, t.id, now() + v_hold, jsonb_build_object('friend', v_c.first_name, 'group', v_group, 'referral_id', v_link.id))
              ON CONFLICT DO NOTHING;
            END IF;
          END IF;
        END IF;
      END IF;
    END IF;
  END IF;
END $$;

-- A card payment made straight from the customer's bank account is not a ledger row, so its cashback is given
-- here, once per payment reference, under the same rules and the same pool lock. It waits a day.
CREATE FUNCTION public.rails_reward_card_cashback(p_partner uuid, p_customer uuid, p_card uuid, p_ref text, p_amount numeric)
RETURNS numeric LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE prog rails_reward_programs; v_c rails_customers; v_amount numeric; v_balance numeric; v_key text;
BEGIN
  IF p_ref IS NULL OR length(p_ref) < 6 OR length(p_ref) > 120 OR p_amount IS NULL OR p_amount <= 0 THEN RETURN 0; END IF;
  v_key := 'card:' || p_ref;
  SELECT * INTO prog FROM rails_reward_programs WHERE partner_id = p_partner AND enabled;
  IF NOT FOUND THEN RETURN 0; END IF;
  SELECT * INTO v_c FROM rails_customers WHERE id = p_customer AND partner_id = p_partner;
  IF NOT FOUND OR v_c.pooled OR v_c.held_at IS NOT NULL THEN RETURN 0; END IF;
  IF EXISTS (SELECT 1 FROM rails_reward_entries WHERE partner_id = p_partner AND source_ref = v_key) THEN RETURN 0; END IF;
  v_amount := public.rails_reward_cashback_amount(prog.cashback, v_c, 'cards', p_amount, 0);
  IF v_amount < 0.01 THEN RETURN 0; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_partner::text, 7410));
  SELECT p.balance INTO v_balance FROM rails_reward_pool(p_partner) p;
  IF v_balance < v_amount THEN RETURN 0; END IF;
  INSERT INTO rails_reward_entries (partner_id, customer_id, kind, amount, source_ref, available_at, details)
  VALUES (p_partner, v_c.id, 'cashback', v_amount, v_key, now() + interval '24 hours', jsonb_build_object('group', 'cards', 'payment', trunc(p_amount, 2), 'card_id', p_card))
  ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN RETURN 0; END IF;
  RETURN v_amount;
END $$;

-- A refund on such a card takes back the cashback its payment earned, when it has not been moved yet.
CREATE FUNCTION public.rails_reward_card_refund(p_partner uuid, p_customer uuid, p_card uuid, p_amount numeric)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_n integer;
BEGIN
  UPDATE rails_reward_entries SET status = 'reversed' WHERE id = (
    SELECT id FROM rails_reward_entries
    WHERE partner_id = p_partner AND customer_id = p_customer AND kind = 'cashback' AND status = 'earned' AND source_ref LIKE 'card:%'
      AND details->>'card_id' = p_card::text AND (details->>'payment')::numeric = trunc(p_amount, 2)
    ORDER BY created_at DESC LIMIT 1);
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END $$;

-- A promo code: once per customer, only with a confirmed bank account, only while uses and the pool last.
CREATE FUNCTION public.rails_reward_promo_claim(p_partner uuid, p_customer uuid, p_code text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_c rails_customers; v_p rails_reward_promos; v_code text := upper(btrim(coalesce(p_code, ''))); v_tries int; v_uses int; v_balance numeric;
BEGIN
  SELECT * INTO v_c FROM rails_customers WHERE id = p_customer AND partner_id = p_partner FOR UPDATE;
  IF NOT FOUND OR v_c.pooled THEN RETURN jsonb_build_object('error', 'customer_not_found'); END IF;
  IF v_c.held_at IS NOT NULL THEN RETURN jsonb_build_object('error', 'customer_held'); END IF;
  SELECT count(*) INTO v_tries FROM rails_reward_promo_tries WHERE customer_id = p_customer AND created_at > now() - interval '1 hour';
  IF v_tries >= 8 THEN RETURN jsonb_build_object('error', 'too_many'); END IF;
  INSERT INTO rails_reward_promo_tries (customer_id) VALUES (p_customer);
  IF v_code !~ '^[A-Z0-9]{4,16}$' THEN RETURN jsonb_build_object('error', 'unknown_code'); END IF;
  SELECT * INTO v_p FROM rails_reward_promos WHERE partner_id = p_partner AND code = v_code;
  IF NOT FOUND OR NOT v_p.active THEN RETURN jsonb_build_object('error', 'unknown_code'); END IF;
  IF v_p.ends_at IS NOT NULL AND v_p.ends_at <= now() THEN RETURN jsonb_build_object('error', 'ended'); END IF;
  IF v_c.safehaven_account_number IS NULL OR v_c.kyc_level < 1 THEN RETURN jsonb_build_object('error', 'verify_first'); END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_partner::text, 7410));
  IF EXISTS (SELECT 1 FROM rails_reward_entries WHERE promo_id = v_p.id AND customer_id = p_customer) THEN RETURN jsonb_build_object('error', 'already_used'); END IF;
  SELECT count(*) INTO v_uses FROM rails_reward_entries WHERE promo_id = v_p.id AND status <> 'reversed';
  IF v_uses >= v_p.max_uses THEN RETURN jsonb_build_object('error', 'used_up'); END IF;
  SELECT p.balance INTO v_balance FROM rails_reward_pool(p_partner) p;
  IF v_balance < v_p.amount THEN RETURN jsonb_build_object('error', 'unavailable'); END IF;
  INSERT INTO rails_reward_entries (partner_id, customer_id, kind, amount, promo_id, details)
  VALUES (p_partner, p_customer, 'promo', trunc(v_p.amount, 2), v_p.id, jsonb_build_object('code', v_p.code));
  RETURN jsonb_build_object('ok', true, 'amount', trunc(v_p.amount, 2));
END $$;

-- Sends the chosen share of what a business has earned since it switched this on into its pool. Under the same
-- lock a cash-out takes, never more than is available, and only in steps of ₦10 or more.
CREATE FUNCTION public.rails_reward_auto_fund(p_partner uuid)
RETURNS numeric LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_p rails_partners; prog rails_reward_programs; v_earned numeric; v_done numeric; v_due numeric; v_avail numeric;
BEGIN
  SELECT * INTO v_p FROM rails_partners WHERE id = p_partner FOR UPDATE;
  IF NOT FOUND OR v_p.status <> 'active' THEN RETURN 0; END IF;
  SELECT * INTO prog FROM rails_reward_programs WHERE partner_id = p_partner;
  IF NOT FOUND OR prog.auto_fund_pct <= 0 OR prog.auto_fund_from IS NULL THEN RETURN 0; END IF;
  SELECT coalesce(sum(public.rails_tx_fee_earned(t) + public.rails_tx_commission_earned(t)), 0) INTO v_earned
    FROM rails_transactions t WHERE t.partner_id = p_partner AND t.status = 'successful' AND t.currency = 'ngn' AND t.created_at >= prog.auto_fund_from;
  SELECT coalesce(sum(amount), 0) INTO v_done FROM rails_reward_fundings
    WHERE partner_id = p_partner AND source = 'earnings' AND status = 'settled' AND idempotency_key LIKE 'auto-%' AND created_at >= prog.auto_fund_from;
  SELECT w.available INTO v_avail FROM rails_partner_wallet(p_partner) w WHERE w.currency = 'ngn';
  v_due := trunc(least(v_earned * prog.auto_fund_pct / 100 - v_done, coalesce(v_avail, 0)), 2);
  IF v_due < 10 THEN RETURN 0; END IF;
  INSERT INTO rails_reward_fundings (partner_id, source, amount, fee, net, status, idempotency_key, paid_amount, paid_at)
  VALUES (p_partner, 'earnings', v_due, 0, v_due, 'settled', 'auto-' || to_char(clock_timestamp() AT TIME ZONE 'UTC', 'YYYYMMDDHH24MISSUS'), v_due, now());
  RETURN v_due;
END $$;

-- Only a customer who has not paid for anything yet can be someone's invited friend (now counting crypto and dollar loads too).
CREATE OR REPLACE FUNCTION public.rails_referral_attach(p_partner uuid, p_friend uuid, p_code text)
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
  IF EXISTS (SELECT 1 FROM rails_transactions WHERE customer_id = v_friend.id AND status = 'successful' AND public.rails_reward_group(kind) IS NOT NULL) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_new');
  END IF;
  INSERT INTO rails_referrals (partner_id, referrer_id, friend_id) VALUES (p_partner, v_from.id, v_friend.id) ON CONFLICT (friend_id) DO NOTHING;
  RETURN jsonb_build_object('ok', true);
END $$;

-- The business's view of its programme in figures.
CREATE OR REPLACE FUNCTION public.rails_reward_stats(p_partner uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT jsonb_build_object(
    'funded', p.funded, 'given', p.given, 'balance', p.balance,
    'cashback', (SELECT coalesce(sum(amount), 0) FROM rails_reward_entries WHERE partner_id = p_partner AND kind IN ('cashback', 'streak') AND status <> 'reversed'),
    'referral', (SELECT coalesce(sum(amount), 0) FROM rails_reward_entries WHERE partner_id = p_partner AND kind IN ('referral', 'welcome', 'commission') AND status <> 'reversed'),
    'promo', (SELECT coalesce(sum(amount), 0) FROM rails_reward_entries WHERE partner_id = p_partner AND kind = 'promo' AND status <> 'reversed'),
    'moved', (SELECT coalesce(sum(amount), 0) FROM rails_reward_redemptions WHERE partner_id = p_partner AND status = 'successful'),
    'customers', (SELECT count(DISTINCT customer_id) FROM rails_reward_entries WHERE partner_id = p_partner AND status <> 'reversed'),
    'invited', (SELECT count(*) FROM rails_referrals WHERE partner_id = p_partner),
    'joined', (SELECT count(*) FROM rails_referrals WHERE partner_id = p_partner AND status = 'rewarded'),
    'fee_paid', (SELECT coalesce(sum(fee), 0) FROM rails_reward_fundings WHERE partner_id = p_partner AND status = 'settled'),
    'from_earnings', (SELECT coalesce(sum(amount), 0) FROM rails_reward_fundings WHERE partner_id = p_partner AND status = 'settled' AND source = 'earnings'))
  FROM rails_reward_pool(p_partner) p
$$;

-- Alerts for a business's own server: kept only when it has somewhere to receive them, and never able to stop a reward.
CREATE FUNCTION public.rails_reward_event(p_partner uuid, p_type text, p_data jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM rails_partners WHERE id = p_partner AND webhook_url IS NOT NULL AND webhook_secret IS NOT NULL) THEN
    INSERT INTO rails_reward_events (partner_id, type, payload) VALUES (p_partner, p_type, jsonb_build_object('type', p_type, 'data', p_data));
  END IF;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'reward alert not kept: %', SQLERRM;
END $$;

CREATE FUNCTION public.rails_reward_entry_event()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_type text;
BEGIN
  IF TG_OP = 'INSERT' THEN v_type := 'reward.earned';
  ELSIF NEW.status = 'reversed' AND OLD.status <> 'reversed' THEN v_type := 'reward.taken_back';
  ELSE RETURN NULL; END IF;
  PERFORM public.rails_reward_event(NEW.partner_id, v_type, jsonb_build_object(
    'id', NEW.id, 'customer_id', NEW.customer_id, 'kind', NEW.kind, 'amount', trunc(NEW.amount, 2)::text, 'currency', 'ngn',
    'status', CASE WHEN NEW.status = 'reversed' THEN 'taken_back' ELSE 'earned' END,
    'available_at', NEW.available_at, 'transaction_id', NEW.tx_id, 'created_at', NEW.created_at));
  RETURN NULL;
END $$;
CREATE TRIGGER rails_reward_entry_event AFTER INSERT OR UPDATE OF status ON public.rails_reward_entries FOR EACH ROW EXECUTE FUNCTION public.rails_reward_entry_event();

CREATE FUNCTION public.rails_reward_redemption_event()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NEW.status NOT IN ('successful', 'failed') OR (TG_OP = 'UPDATE' AND NEW.status IS NOT DISTINCT FROM OLD.status) THEN RETURN NULL; END IF;
  PERFORM public.rails_reward_event(NEW.partner_id, CASE WHEN NEW.status = 'successful' THEN 'reward.moved' ELSE 'reward.move_failed' END, jsonb_build_object(
    'id', NEW.id, 'customer_id', NEW.customer_id, 'amount', trunc(NEW.amount, 2)::text, 'currency', 'ngn', 'destination', NEW.destination, 'status', NEW.status, 'created_at', NEW.created_at));
  RETURN NULL;
END $$;
CREATE TRIGGER rails_reward_redemption_event AFTER INSERT OR UPDATE OF status ON public.rails_reward_redemptions FOR EACH ROW EXECUTE FUNCTION public.rails_reward_redemption_event();

CREATE FUNCTION public.rails_referral_event()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_type text;
BEGIN
  IF TG_OP = 'INSERT' THEN v_type := 'reward.invite_joined';
  ELSIF NEW.status = 'rewarded' AND OLD.status <> 'rewarded' THEN v_type := 'reward.invite_rewarded';
  ELSE RETURN NULL; END IF;
  PERFORM public.rails_reward_event(NEW.partner_id, v_type, jsonb_build_object(
    'id', NEW.id, 'customer_id', NEW.referrer_id, 'friend_id', NEW.friend_id, 'status', NEW.status, 'transaction_id', NEW.qualified_tx, 'created_at', NEW.created_at));
  RETURN NULL;
END $$;
CREATE TRIGGER rails_referral_event AFTER INSERT OR UPDATE OF status ON public.rails_referrals FOR EACH ROW EXECUTE FUNCTION public.rails_referral_event();

REVOKE ALL ON FUNCTION public.rails_reward_group(text), public.rails_reward_cashback_amount(jsonb, public.rails_customers, text, numeric, numeric),
  public.rails_reward_card_cashback(uuid, uuid, uuid, text, numeric), public.rails_reward_card_refund(uuid, uuid, uuid, numeric),
  public.rails_reward_promo_claim(uuid, uuid, text), public.rails_reward_auto_fund(uuid), public.rails_reward_event(uuid, text, jsonb),
  public.rails_reward_entry_event(), public.rails_reward_redemption_event(), public.rails_referral_event() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rails_reward_card_cashback(uuid, uuid, uuid, text, numeric), public.rails_reward_card_refund(uuid, uuid, uuid, numeric),
  public.rails_reward_promo_claim(uuid, uuid, text), public.rails_reward_auto_fund(uuid) TO service_role;