ALTER TABLE public.rails_card_ledger DROP CONSTRAINT rails_card_ledger_kind_check;
ALTER TABLE public.rails_card_ledger ADD CONSTRAINT rails_card_ledger_kind_check CHECK (kind IN ('load', 'hold', 'release', 'capture', 'refund', 'unload'));

-- Takes money off a float card, once per reference, and only when the card's free balance (holds counted) covers it.
CREATE FUNCTION public.rails_card_unload(p_card uuid, p_partner uuid, p_amount numeric, p_ref text)
RETURNS jsonb LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  v_card public.rails_cards%ROWTYPE;
  v_amt numeric;
  v_bal numeric;
BEGIN
  IF p_ref IS NULL OR p_ref = '' OR p_amount IS NULL OR p_amount <= 0 OR round(p_amount, 2) <> p_amount THEN
    RETURN jsonb_build_object('taken', false, 'reason', 'invalid_request');
  END IF;
  v_amt := round(p_amount, 2);
  SELECT * INTO v_card FROM public.rails_cards WHERE id = p_card AND partner_id = p_partner FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('taken', false, 'reason', 'unknown_card'); END IF;
  IF v_card.funding <> 'float' THEN RETURN jsonb_build_object('taken', false, 'reason', 'not_float'); END IF;
  IF EXISTS (SELECT 1 FROM public.rails_card_ledger WHERE card_id = v_card.id AND kind = 'unload' AND ref = p_ref) THEN
    RETURN jsonb_build_object('taken', true, 'replayed', true, 'balance', public.rails_card_balance(v_card.id));
  END IF;
  SELECT COALESCE(SUM(delta), 0) INTO v_bal FROM public.rails_card_ledger WHERE card_id = v_card.id;
  IF v_bal < v_amt THEN RETURN jsonb_build_object('taken', false, 'reason', 'insufficient_funds', 'balance', v_bal); END IF;
  INSERT INTO public.rails_card_ledger (card_id, partner_id, kind, ref, delta) VALUES (v_card.id, v_card.partner_id, 'unload', p_ref, -v_amt);
  RETURN jsonb_build_object('taken', true, 'replayed', false, 'balance', v_bal - v_amt);
END $$;
REVOKE ALL ON FUNCTION public.rails_card_unload(uuid, uuid, numeric, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rails_card_unload(uuid, uuid, numeric, text) TO service_role;

-- A completed card withdrawal gives the float back what was taken off the card, less the fee; until then it adds nothing.
CREATE OR REPLACE FUNCTION public.rails_pooled_balance(p_customer uuid)
RETURNS numeric
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT COALESCE(SUM(CASE
    WHEN kind = 'virtual_account' AND details->>'source' = 'verified_collection' AND status = 'successful' THEN amount
    WHEN kind = 'card_withdrawal' THEN CASE WHEN status = 'successful' THEN amount - fee ELSE 0 END
    WHEN kind <> 'virtual_account' AND status <> 'failed' THEN -(amount + fee)
    ELSE 0 END), 0)
  FROM public.rails_transactions
  WHERE customer_id = p_customer AND currency = 'ngn';
$$;