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
    v_delta := CASE WHEN v_hold IS NOT NULL AND NOT v_released AND NOT v_captured THEN v_hold - v_capture ELSE -v_capture END;
    INSERT INTO public.rails_card_ledger (card_id, partner_id, kind, ref, auth, delta, details)
      VALUES (v_card.id, v_card.partner_id, 'capture', v_ref, NULLIF(p_auth, ''), v_delta, jsonb_build_object('provider_amount', v_amt, 'quarter_fee', v_fee, 'total_card_fee', COALESCE((v_hold_details->>'total_card_fee')::numeric, v_fee), 'total_debit', v_capture)) ON CONFLICT (card_id, kind, ref) DO NOTHING;
    GET DIAGNOSTICS v_new = ROW_COUNT;
  ELSIF p_event = 'refund' THEN
    v_ref := COALESCE(NULLIF(p_tx, ''), NULLIF(p_auth, ''));
    IF v_ref IS NULL OR v_amt <= 0 THEN RETURN jsonb_build_object('applied', false, 'reason', 'invalid_request'); END IF;
    IF v_released AND NOT v_captured THEN RETURN jsonb_build_object('applied', false, 'reason', 'already_released'); END IF;
    INSERT INTO public.rails_card_ledger (card_id, partner_id, kind, ref, auth, delta)
      VALUES (v_card.id, v_card.partner_id, 'refund', v_ref, NULLIF(p_auth, ''), v_amt) ON CONFLICT (card_id, kind, ref) DO NOTHING;
    GET DIAGNOSTICS v_new = ROW_COUNT;
  ELSE
    RETURN jsonb_build_object('applied', false, 'reason', 'unknown_event');
  END IF;
  RETURN jsonb_build_object('applied', v_new = 1, 'balance', public.rails_card_balance(v_card.id), 'partner_id', v_card.partner_id, 'customer_id', v_card.customer_id, 'quarter_fee', v_fee, 'total_card_fee', COALESCE((v_hold_details->>'total_card_fee')::numeric, v_fee), 'total_debit', v_amt + v_fee);
END $$;

REVOKE ALL ON FUNCTION public.rails_card_settle(uuid, text, text, text, numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rails_card_settle(uuid, text, text, text, numeric) TO service_role;
