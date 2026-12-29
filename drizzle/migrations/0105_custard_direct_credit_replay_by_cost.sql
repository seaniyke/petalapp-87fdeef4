CREATE OR REPLACE FUNCTION public.rails_custard_spend(p_partner uuid, p_ref text, p_cost_cents integer, p_charge numeric, p_details jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_ref text := 'custard-use-' || p_ref;
  v_charge numeric := round(p_charge, 4);
  v_had text;
  v_found boolean;
  v_bal numeric;
BEGIN
  IF p_partner IS NULL OR p_ref IS NULL OR length(p_ref) < 1 OR p_cost_cents IS NULL OR p_cost_cents <= 0 OR v_charge IS NULL OR v_charge <= 0 THEN
    RETURN jsonb_build_object('state', 'invalid');
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_partner::text, 4417));
  SELECT details->>'cost_cents' INTO v_had FROM public.rails_partner_credits WHERE partner_id = p_partner AND ref = v_ref;
  v_found := FOUND;
  SELECT COALESCE(SUM(amount_usd), 0) INTO v_bal FROM public.rails_partner_credits WHERE partner_id = p_partner;
  IF v_found THEN
    RETURN jsonb_build_object('state', CASE WHEN v_had = p_cost_cents::text THEN 'replayed' ELSE 'conflict' END, 'balance', v_bal);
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