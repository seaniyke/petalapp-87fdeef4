ALTER TABLE public.rails_partners ADD COLUMN card_funding text CHECK (card_funding IN ('float'));
COMMENT ON COLUMN public.rails_partners.card_funding IS 'float: naira cards spend from balances Quarter keeps, loaded from the business''s company float. Null: cards tied to the customer''s own bank account.';

ALTER TABLE public.rails_cards DROP CONSTRAINT rails_cards_funding_check;
ALTER TABLE public.rails_cards ADD CONSTRAINT rails_cards_funding_check CHECK (funding IN ('prepaid', 'account', 'float'));

CREATE TABLE public.rails_card_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  card_id uuid NOT NULL REFERENCES public.rails_cards(id),
  partner_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('load', 'hold', 'release', 'capture', 'refund')),
  ref text NOT NULL,
  auth text,
  delta numeric(20,2) NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (card_id, kind, ref)
);
CREATE INDEX rails_card_ledger_auth_idx ON public.rails_card_ledger (card_id, auth) WHERE auth IS NOT NULL;
CREATE INDEX rails_card_ledger_partner_idx ON public.rails_card_ledger (partner_id, created_at DESC);
GRANT ALL ON public.rails_card_ledger TO service_role;
ALTER TABLE public.rails_card_ledger ENABLE ROW LEVEL SECURITY;

-- What a float card may still spend: the sum of its lines.
CREATE FUNCTION public.rails_card_balance(p_card uuid)
RETURNS numeric LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT COALESCE(SUM(delta), 0) FROM public.rails_card_ledger WHERE card_id = p_card;
$$;

-- The balance the card provider asks for, by its own card id; null for a card that is not a float card.
CREATE FUNCTION public.rails_card_gateway_balance(p_sudo_card text)
RETURNS numeric LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT public.rails_card_balance(c.id) FROM public.rails_cards c WHERE c.sudo_card_id = p_sudo_card AND c.funding = 'float';
$$;

-- Approves a payment only when the card's balance covers it, and holds the money in the same step.
CREATE FUNCTION public.rails_card_authorize(p_sudo_card text, p_amount numeric, p_auth text, p_details jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  v_card public.rails_cards%ROWTYPE;
  v_amt numeric;
  v_prev numeric;
  v_bal numeric;
  v_held timestamptz;
  v_status text;
BEGIN
  IF p_auth IS NULL OR p_auth = '' OR p_amount IS NULL OR p_amount <= 0 THEN
    RETURN jsonb_build_object('approved', false, 'reason', 'invalid_request');
  END IF;
  v_amt := ceil(p_amount * 100) / 100;
  SELECT * INTO v_card FROM public.rails_cards WHERE sudo_card_id = p_sudo_card FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('approved', false, 'reason', 'unknown_card'); END IF;
  SELECT delta INTO v_prev FROM public.rails_card_ledger WHERE card_id = v_card.id AND kind = 'hold' AND ref = p_auth;
  IF FOUND THEN
    RETURN jsonb_build_object('approved', v_prev = -v_amt, 'reason', 'replayed', 'card_id', v_card.id, 'partner_id', v_card.partner_id, 'customer_id', v_card.customer_id);
  END IF;
  IF v_card.funding <> 'float' THEN RETURN jsonb_build_object('approved', false, 'reason', 'not_float'); END IF;
  IF v_card.status <> 'active' THEN RETURN jsonb_build_object('approved', false, 'reason', 'card_inactive', 'card_id', v_card.id); END IF;
  SELECT c.held_at, p.status INTO v_held, v_status
    FROM public.rails_customers c JOIN public.rails_partners p ON p.id = c.partner_id
    WHERE c.id = v_card.customer_id AND c.partner_id = v_card.partner_id;
  IF NOT FOUND OR v_held IS NOT NULL OR v_status <> 'active' THEN
    RETURN jsonb_build_object('approved', false, 'reason', 'not_allowed', 'card_id', v_card.id);
  END IF;
  SELECT COALESCE(SUM(delta), 0) INTO v_bal FROM public.rails_card_ledger WHERE card_id = v_card.id;
  IF v_bal < v_amt THEN
    RETURN jsonb_build_object('approved', false, 'reason', 'insufficient_funds', 'card_id', v_card.id, 'balance', v_bal);
  END IF;
  INSERT INTO public.rails_card_ledger (card_id, partner_id, kind, ref, auth, delta, details)
    VALUES (v_card.id, v_card.partner_id, 'hold', p_auth, p_auth, -v_amt, COALESCE(p_details, '{}'::jsonb));
  RETURN jsonb_build_object('approved', true, 'reason', 'approved', 'card_id', v_card.id, 'partner_id', v_card.partner_id, 'customer_id', v_card.customer_id, 'balance', v_bal - v_amt);
END $$;

-- Adds a load to a float card, once per reference.
CREATE FUNCTION public.rails_card_load(p_card uuid, p_amount numeric, p_ref text)
RETURNS jsonb LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  v_card public.rails_cards%ROWTYPE;
  v_new int;
BEGIN
  IF p_ref IS NULL OR p_ref = '' OR p_amount IS NULL OR p_amount <= 0 THEN RAISE EXCEPTION 'invalid load'; END IF;
  SELECT * INTO v_card FROM public.rails_cards WHERE id = p_card FOR UPDATE;
  IF NOT FOUND OR v_card.funding <> 'float' THEN RAISE EXCEPTION 'not a float card'; END IF;
  INSERT INTO public.rails_card_ledger (card_id, partner_id, kind, ref, delta)
    VALUES (v_card.id, v_card.partner_id, 'load', p_ref, round(p_amount, 2))
    ON CONFLICT (card_id, kind, ref) DO NOTHING;
  GET DIAGNOSTICS v_new = ROW_COUNT;
  RETURN jsonb_build_object('added', v_new = 1, 'balance', public.rails_card_balance(v_card.id));
END $$;

-- Settles what the card provider later reports about a payment: completed, never completed, or refunded. Each is applied once.
CREATE FUNCTION public.rails_card_settle(p_card uuid, p_event text, p_auth text, p_tx text, p_amount numeric)
RETURNS jsonb LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  v_card public.rails_cards%ROWTYPE;
  v_amt numeric := round(abs(COALESCE(p_amount, 0)), 2);
  v_hold numeric;
  v_released boolean := false;
  v_captured boolean := false;
  v_delta numeric;
  v_ref text;
  v_new int := 0;
BEGIN
  SELECT * INTO v_card FROM public.rails_cards WHERE id = p_card FOR UPDATE;
  IF NOT FOUND OR v_card.funding <> 'float' THEN RETURN jsonb_build_object('applied', false, 'reason', 'not_float'); END IF;
  IF p_auth IS NOT NULL AND p_auth <> '' THEN
    SELECT -delta INTO v_hold FROM public.rails_card_ledger WHERE card_id = v_card.id AND kind = 'hold' AND ref = p_auth;
    v_released := EXISTS (SELECT 1 FROM public.rails_card_ledger WHERE card_id = v_card.id AND kind = 'release' AND ref = p_auth);
    v_captured := EXISTS (SELECT 1 FROM public.rails_card_ledger WHERE card_id = v_card.id AND kind = 'capture' AND auth = p_auth);
  END IF;

  IF p_event = 'release' THEN
    IF v_hold IS NULL OR v_captured THEN RETURN jsonb_build_object('applied', false, 'reason', 'nothing_held'); END IF;
    INSERT INTO public.rails_card_ledger (card_id, partner_id, kind, ref, auth, delta)
      VALUES (v_card.id, v_card.partner_id, 'release', p_auth, p_auth, v_hold) ON CONFLICT (card_id, kind, ref) DO NOTHING;
    GET DIAGNOSTICS v_new = ROW_COUNT;
  ELSIF p_event = 'capture' THEN
    v_ref := COALESCE(NULLIF(p_tx, ''), NULLIF(p_auth, ''));
    IF v_ref IS NULL OR v_amt <= 0 THEN RETURN jsonb_build_object('applied', false, 'reason', 'invalid_request'); END IF;
    -- The first completed payment of a held authorisation only corrects the difference; anything else is taken in full.
    v_delta := CASE WHEN v_hold IS NOT NULL AND NOT v_released AND NOT v_captured THEN v_hold - v_amt ELSE -v_amt END;
    INSERT INTO public.rails_card_ledger (card_id, partner_id, kind, ref, auth, delta)
      VALUES (v_card.id, v_card.partner_id, 'capture', v_ref, NULLIF(p_auth, ''), v_delta) ON CONFLICT (card_id, kind, ref) DO NOTHING;
    GET DIAGNOSTICS v_new = ROW_COUNT;
  ELSIF p_event = 'refund' THEN
    v_ref := COALESCE(NULLIF(p_tx, ''), NULLIF(p_auth, ''));
    IF v_ref IS NULL OR v_amt <= 0 THEN RETURN jsonb_build_object('applied', false, 'reason', 'invalid_request'); END IF;
    -- A hold that was already given back and never completed has nothing left to refund.
    IF v_released AND NOT v_captured THEN RETURN jsonb_build_object('applied', false, 'reason', 'already_released'); END IF;
    INSERT INTO public.rails_card_ledger (card_id, partner_id, kind, ref, auth, delta)
      VALUES (v_card.id, v_card.partner_id, 'refund', v_ref, NULLIF(p_auth, ''), v_amt) ON CONFLICT (card_id, kind, ref) DO NOTHING;
    GET DIAGNOSTICS v_new = ROW_COUNT;
  ELSE
    RETURN jsonb_build_object('applied', false, 'reason', 'unknown_event');
  END IF;
  RETURN jsonb_build_object('applied', v_new = 1, 'balance', public.rails_card_balance(v_card.id));
END $$;

-- Switches a business to float cards: its company float customer (made once) and its price per card.
CREATE FUNCTION public.quarter_enable_card_float(p_partner uuid, p_card_price numeric)
RETURNS uuid LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  v_partner public.rails_partners%ROWTYPE;
  v_float uuid;
BEGIN
  IF p_card_price IS NULL OR p_card_price < 0 THEN RAISE EXCEPTION 'invalid card price'; END IF;
  SELECT * INTO v_partner FROM public.rails_partners WHERE id = p_partner FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'business not found'; END IF;
  SELECT id INTO v_float FROM public.rails_customers WHERE partner_id = p_partner AND pooled;
  IF v_float IS NULL THEN
    INSERT INTO public.rails_customers (partner_id, external_ref, first_name, last_name, company_name, email, phone, status, account_type, pooled)
      VALUES (p_partner, 'card-float', v_partner.name, 'Float', v_partner.name, COALESCE(v_partner.owner_email, 'hello@usequarter.com'), '00000000000', 'active', 'business', true)
      RETURNING id INTO v_float;
  END IF;
  UPDATE public.rails_partners
    SET card_funding = 'float',
        fee_schedule = jsonb_set(COALESCE(fee_schedule, '{}'::jsonb), '{card_issuance}', jsonb_build_object('flat', trim_scale(p_card_price)::text, 'partner_pct', 0)),
        updated_at = now()
    WHERE id = p_partner;
  RETURN v_float;
END $$;

REVOKE ALL ON FUNCTION public.rails_card_balance(uuid), public.rails_card_gateway_balance(text), public.rails_card_authorize(text, numeric, text, jsonb), public.rails_card_load(uuid, numeric, text), public.rails_card_settle(uuid, text, text, text, numeric), public.quarter_enable_card_float(uuid, numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rails_card_balance(uuid), public.rails_card_gateway_balance(text), public.rails_card_authorize(text, numeric, text, jsonb), public.rails_card_load(uuid, numeric, text), public.rails_card_settle(uuid, text, text, text, numeric), public.quarter_enable_card_float(uuid, numeric) TO service_role;