ALTER TABLE public.rails_partners ADD COLUMN custard_direct_at timestamptz;
COMMENT ON COLUMN public.rails_partners.custard_direct_at IS 'When Custard AI first spent straight from this business''s Quarter credit. Reserve cover notices kept after this are not charged again.';

CREATE OR REPLACE FUNCTION public.rails_custard_spend(p_partner uuid, p_ref text, p_cost_cents integer, p_charge numeric, p_details jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_ref text := 'custard-use-' || p_ref;
  v_charge numeric := round(p_charge, 4);
  v_had numeric;
  v_bal numeric;
BEGIN
  IF p_partner IS NULL OR p_ref IS NULL OR length(p_ref) < 1 OR p_cost_cents IS NULL OR p_cost_cents <= 0 OR v_charge IS NULL OR v_charge <= 0 THEN
    RETURN jsonb_build_object('state', 'invalid');
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_partner::text, 4417));
  SELECT -amount_usd INTO v_had FROM public.rails_partner_credits WHERE partner_id = p_partner AND ref = v_ref;
  SELECT COALESCE(SUM(amount_usd), 0) INTO v_bal FROM public.rails_partner_credits WHERE partner_id = p_partner;
  IF v_had IS NOT NULL THEN
    RETURN jsonb_build_object('state', CASE WHEN v_had = v_charge THEN 'replayed' ELSE 'conflict' END, 'balance', v_bal);
  END IF;
  IF v_bal < v_charge THEN
    RETURN jsonb_build_object('state', 'insufficient', 'balance', v_bal);
  END IF;
  INSERT INTO public.rails_partner_credits (partner_id, amount_usd, kind, ref, details)
  VALUES (p_partner, -v_charge, 'support', v_ref, COALESCE(p_details, '{}'::jsonb) || jsonb_build_object('cost_cents', p_cost_cents, 'direct', true));
  UPDATE public.rails_partners SET custard_direct_at = now() WHERE id = p_partner AND custard_direct_at IS NULL;
  RETURN jsonb_build_object('state', 'spent', 'balance', v_bal - v_charge);
END
$$;
REVOKE EXECUTE ON FUNCTION public.rails_custard_spend(uuid, text, integer, numeric, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rails_custard_spend(uuid, text, integer, numeric, jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.rails_custard_refund(p_partner uuid, p_ref text, p_cents integer)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_spend record;
  v_cost numeric;
  v_back numeric;
  v_bal numeric;
  v_done boolean;
BEGIN
  IF p_partner IS NULL OR p_ref IS NULL OR p_cents IS NULL OR p_cents <= 0 THEN
    RETURN jsonb_build_object('state', 'invalid');
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_partner::text, 4417));
  SELECT amount_usd, details INTO v_spend FROM public.rails_partner_credits WHERE partner_id = p_partner AND ref = 'custard-use-' || p_ref;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('state', 'unknown');
  END IF;
  SELECT EXISTS (SELECT 1 FROM public.rails_partner_credits WHERE partner_id = p_partner AND ref = 'custard-refund-' || p_ref) INTO v_done;
  IF NOT v_done THEN
    v_cost := CASE WHEN v_spend.details->>'cost_cents' ~ '^[0-9]+$' THEN (v_spend.details->>'cost_cents')::numeric END;
    IF v_cost IS NULL OR v_cost <= 0 OR p_cents > v_cost THEN
      RETURN jsonb_build_object('state', 'too_much');
    END IF;
    -- Never more than was taken: the share is cut down, not rounded up.
    v_back := trunc(-v_spend.amount_usd * p_cents / v_cost, 4);
    IF v_back > 0 THEN
      INSERT INTO public.rails_partner_credits (partner_id, amount_usd, kind, ref, details)
      VALUES (p_partner, v_back, 'support', 'custard-refund-' || p_ref, jsonb_build_object('cost_cents', p_cents, 'direct', true, 'returned', true));
    END IF;
  END IF;
  SELECT COALESCE(SUM(amount_usd), 0) INTO v_bal FROM public.rails_partner_credits WHERE partner_id = p_partner;
  RETURN jsonb_build_object('state', CASE WHEN v_done THEN 'replayed' ELSE 'returned' END, 'balance', v_bal);
END
$$;
REVOKE EXECUTE ON FUNCTION public.rails_custard_refund(uuid, text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rails_custard_refund(uuid, text, integer) TO service_role;