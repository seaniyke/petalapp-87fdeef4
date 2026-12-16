CREATE TABLE public.rails_fee_defaults (
  operation text PRIMARY KEY,
  rule jsonb NOT NULL DEFAULT '{}'::jsonb,
  note text,
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.rails_fee_defaults TO service_role;
ALTER TABLE public.rails_fee_defaults ENABLE ROW LEVEL SECURITY;

INSERT INTO public.rails_fee_defaults (operation, rule, note) VALUES
  ('virtual_account', '{"flat":"0"}', 'Opening a naira account'),
  ('bank_transfer', '{"tiers":[{"from":"0","fee":"15","platform":"10"},{"from":"5000","fee":"25","platform":"15"},{"from":"20000","fee":"50","platform":"30"},{"from":"1000000","fee":"100","platform":"50"}]}', 'Naira bank transfer, by amount band'),
  ('bank_deposit', '{"flat":"0"}', 'No deposit fee'),
  ('crypto_withdrawal', '{"flat":"0"}', NULL),
  ('crypto_deposit', '{"flat":"0"}', NULL),
  ('conversion', '{"spread_bps":200,"usdt_fee":"1"}', 'Crypto buy/sell: rate margin is platform-only, flat USDT fee is shared'),
  ('vas_airtime', '{"flat":"0","commission_partner_pct":50}', 'Airtime: no surcharge, commission shared'),
  ('vas_data', '{"flat":"0","commission_partner_pct":0}', 'Data: no surcharge'),
  ('vas_cable_tv', '{"flat":"100","partner_pct":50,"commission_partner_pct":0}', 'Cable TV surcharge'),
  ('vas_utility', '{"flat":"100","partner_pct":50,"commission_partner_pct":0}', 'Electricity surcharge'),
  ('card_issuance', '{"flat":"1000","partner_pct":40}', 'Naira card: customer pays 1,000, partner keeps 400'),
  ('card_topup', '{"percent":1,"min":"50","cap":"500"}', 'Naira card load'),
  ('usd_card_issuance', '{"flat":"2","partner_pct":0,"platform_only":true}', 'Dollar card, in dollars'),
  ('usd_card_topup', '{"percent":1.5,"min":"0.50","partner_pct":0,"platform_only":true,"spread_bps":300}', 'Dollar card load, in dollars; spread_bps is the exchange margin on loads'),
  ('usd_card_withdrawal', '{"flat":"0","partner_pct":0,"platform_only":true}', NULL),
  ('usd_deposit', '{"percent":1,"min":"1","partner_pct":0,"platform_only":true}', 'Dollar payment received, in dollars'),
  ('usd_conversion', '{"flat":"0","partner_pct":0,"platform_only":true,"spread_bps":300}', 'Dollar payout; spread_bps is the exchange margin on payouts'),
  ('partner_payout', '{"flat":"25"}', 'Partner cash-out of earnings, in naira'),
  ('kyc_verification', '{"flat":"0.75"}', 'Identity check, in dollars (not charged yet)'),
  ('support_resolution', '{"flat":"0.15"}', 'Resolved support request, in dollars (not charged yet)');

ALTER TABLE public.rails_partners
  ADD COLUMN settlement_bank_code text,
  ADD COLUMN settlement_bank_name text,
  ADD COLUMN settlement_account_number text,
  ADD COLUMN settlement_account_name text,
  ADD COLUMN owner_user_id uuid;

CREATE TABLE public.rails_partner_payouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id uuid NOT NULL REFERENCES public.rails_partners(id),
  currency text NOT NULL DEFAULT 'ngn',
  amount numeric NOT NULL CHECK (amount > 0),
  fee numeric NOT NULL DEFAULT 0 CHECK (fee >= 0),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','successful','failed')),
  idempotency_key text NOT NULL,
  bank_code text NOT NULL,
  account_number text NOT NULL,
  account_name text,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (partner_id, idempotency_key)
);
CREATE INDEX rails_partner_payouts_partner_created_idx ON public.rails_partner_payouts (partner_id, created_at DESC);
GRANT ALL ON public.rails_partner_payouts TO service_role;
ALTER TABLE public.rails_partner_payouts ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.rails_partner_wallet(p_partner uuid)
RETURNS TABLE (currency text, earned numeric, paid_out numeric, pending numeric, available numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH e AS (
    SELECT t.currency,
           sum(t.partner_share + CASE WHEN t.details->'commission'->>'partner_share' ~ '^[0-9]+(\.[0-9]+)?$'
                                      THEN (t.details->'commission'->>'partner_share')::numeric ELSE 0 END) AS earned
    FROM rails_transactions t
    WHERE t.partner_id = p_partner AND t.status = 'successful'
      AND coalesce(t.details->>'fee_collection', '') <> 'owed'
    GROUP BY t.currency
  ), o AS (
    SELECT y.currency,
           coalesce(sum(y.amount + y.fee) FILTER (WHERE y.status = 'successful'), 0) AS paid,
           coalesce(sum(y.amount + y.fee) FILTER (WHERE y.status = 'pending'), 0) AS pending
    FROM rails_partner_payouts y
    WHERE y.partner_id = p_partner
    GROUP BY y.currency
  )
  SELECT coalesce(e.currency, o.currency),
         coalesce(e.earned, 0), coalesce(o.paid, 0), coalesce(o.pending, 0),
         coalesce(e.earned, 0) - coalesce(o.paid, 0) - coalesce(o.pending, 0)
  FROM e FULL JOIN o ON o.currency = e.currency
$$;

CREATE OR REPLACE FUNCTION public.rails_reserve_partner_payout(p_partner uuid, p_amount numeric, p_fee numeric, p_key text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_p rails_partners;
  v_row rails_partner_payouts;
  v_avail numeric;
BEGIN
  SELECT * INTO v_p FROM rails_partners WHERE id = p_partner FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error', 'partner_not_found'); END IF;
  SELECT * INTO v_row FROM rails_partner_payouts WHERE partner_id = p_partner AND idempotency_key = p_key;
  IF FOUND THEN RETURN jsonb_build_object('payout', to_jsonb(v_row), 'replayed', true); END IF;
  IF p_amount IS NULL OR p_amount <= 0 OR p_fee IS NULL OR p_fee < 0 OR p_key IS NULL OR length(p_key) < 8 THEN
    RETURN jsonb_build_object('error', 'invalid_request');
  END IF;
  IF v_p.settlement_account_number IS NULL OR v_p.settlement_bank_code IS NULL THEN
    RETURN jsonb_build_object('error', 'settlement_account_not_set');
  END IF;
  SELECT w.available INTO v_avail FROM rails_partner_wallet(p_partner) w WHERE w.currency = 'ngn';
  v_avail := coalesce(v_avail, 0);
  IF v_avail < p_amount + p_fee THEN
    RETURN jsonb_build_object('error', 'insufficient_earnings', 'available', v_avail);
  END IF;
  INSERT INTO rails_partner_payouts (partner_id, currency, amount, fee, idempotency_key, bank_code, account_number, account_name)
  VALUES (p_partner, 'ngn', p_amount, p_fee, p_key, v_p.settlement_bank_code, v_p.settlement_account_number, v_p.settlement_account_name)
  RETURNING * INTO v_row;
  RETURN jsonb_build_object('payout', to_jsonb(v_row), 'replayed', false);
END
$$;

REVOKE ALL ON FUNCTION public.rails_partner_wallet(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rails_reserve_partner_payout(uuid, numeric, numeric, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rails_partner_wallet(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.rails_reserve_partner_payout(uuid, numeric, numeric, text) TO service_role;