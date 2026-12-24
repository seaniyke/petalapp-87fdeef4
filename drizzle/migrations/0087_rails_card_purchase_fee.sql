-- Owner decision, 24 Dec 2026: a successful float-card purchase costs a ₦10 total processing fee,
-- including Sudo's own charge and VAT. Quarter keeps the remainder; a declined payment has no Quarter fee.
INSERT INTO public.rails_fee_defaults (operation, rule, note) VALUES
  ('card_purchase', '{"flat":"10","partner_pct":0,"platform_only":true}', 'Naira float-card purchase: total processing fee including provider charge and VAT; the remainder is Quarter''s')
ON CONFLICT (operation) DO UPDATE SET rule = EXCLUDED.rule, note = EXCLUDED.note, updated_at = now();

-- Approves a payment only when the card's balance covers the provider's charge plus Quarter's fee, and holds both.
CREATE OR REPLACE FUNCTION public.rails_card_authorize(p_sudo_card text, p_amount numeric, p_auth text, p_details jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  v_card public.rails_cards%ROWTYPE;
  v_amt numeric;
  v_fee numeric;
  v_prev numeric;
  v_bal numeric;
  v_held timestamptz;
  v_status text;
BEGIN
  IF p_auth IS NULL OR p_auth = '' OR p_amount IS NULL OR p_amount <= 0 THEN
    RETURN jsonb_build_object('approved', false, 'reason', 'invalid_request');
  END IF;
  v_fee := round(greatest(COALESCE((p_details->>'quarter_fee')::numeric, 0), 0), 2);
  v_amt := ceil(p_amount * 100) / 100 + v_fee;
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
    RETURN jsonb_build_object('approved', false, 'reason', 'insufficient_funds', 'card_id', v_card.id, 'balance', v_bal, 'required', v_amt, 'quarter_fee', v_fee);
  END IF;
  INSERT INTO public.rails_card_ledger (card_id, partner_id, kind, ref, auth, delta, details)
    VALUES (v_card.id, v_card.partner_id, 'hold', p_auth, p_auth, -v_amt, COALESCE(p_details, '{}'::jsonb));
  RETURN jsonb_build_object('approved', true, 'reason', 'approved', 'card_id', v_card.id, 'partner_id', v_card.partner_id, 'customer_id', v_card.customer_id, 'balance', v_bal - v_amt, 'quarter_fee', v_fee);
END $$;

-- Settles what the card provider later reports. The held Quarter fee is captured with the provider's amount;
-- releases and refunds never create a new Quarter fee.
CREATE OR REPLACE FUNCTION public.rails_card_settle(p_card uuid, p_event text, p_auth text, p_tx text, p_amount numeric)
RETURNS jsonb LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  v_card public.rails_cards%ROWTYPE;
  v_amt numeric := round(abs(COALESCE(p_amount, 0)), 2);
  v_hold numeric;
  v_hold_details jsonb;
  v_fee numeric := 0;
  v_released boolean := false;
  v_captured boolean := false;
  v_delta numeric;
  v_capture numeric;
  v_ref text;
  v_new int := 0;
BEGIN
  SELECT * INTO v_card FROM public.rails_cards WHERE id = p_card FOR UPDATE;
  IF NOT FOUND OR v_card.funding <> 'float' THEN RETURN jsonb_build_object('applied', false, 'reason', 'not_float'); END IF;
  IF p_auth IS NOT NULL AND p_auth <> '' THEN
    SELECT -delta, details INTO v_hold, v_hold_details FROM public.rails_card_ledger WHERE card_id = v_card.id AND kind = 'hold' AND ref = p_auth;
    IF v_hold_details IS NOT NULL THEN
      v_fee := round(greatest(COALESCE((v_hold_details->>'quarter_fee')::numeric, 0), 0), 2);
    END IF;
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
    v_capture := v_amt + v_fee;
    -- The first completed payment of a held authorisation only corrects the difference; anything else is taken in full.
    v_delta := CASE WHEN v_hold IS NOT NULL AND NOT v_released AND NOT v_captured THEN v_hold - v_capture ELSE -v_capture END;
    INSERT INTO public.rails_card_ledger (card_id, partner_id, kind, ref, auth, delta, details)
      VALUES (v_card.id, v_card.partner_id, 'capture', v_ref, NULLIF(p_auth, ''), v_delta, jsonb_build_object('provider_amount', v_amt, 'quarter_fee', v_fee, 'total_card_fee', v_capture)) ON CONFLICT (card_id, kind, ref) DO NOTHING;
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
  RETURN jsonb_build_object('applied', v_new = 1, 'balance', public.rails_card_balance(v_card.id), 'partner_id', v_card.partner_id, 'customer_id', v_card.customer_id, 'quarter_fee', v_fee, 'total_card_fee', v_amt + v_fee);
END $$;

REVOKE ALL ON FUNCTION public.rails_card_authorize(text, numeric, text, jsonb), public.rails_card_settle(uuid, text, text, text, numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rails_card_authorize(text, numeric, text, jsonb), public.rails_card_settle(uuid, text, text, text, numeric) TO service_role;
