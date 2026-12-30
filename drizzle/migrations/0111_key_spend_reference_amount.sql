CREATE OR REPLACE FUNCTION public.rails_key_reserve_spend(p_key uuid, p_ref text, p_amount numeric, p_cap numeric, p_since timestamptz) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE used numeric; kept numeric;
BEGIN
  IF p_amount IS NULL OR p_amount <= 0 OR p_cap IS NULL OR p_ref IS NULL OR length(p_ref) = 0 THEN RETURN jsonb_build_object('result', 'invalid'); END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_key::text, 7533));
  SELECT amount INTO kept FROM public.rails_key_spends WHERE key_id = p_key AND ref = p_ref;
  IF FOUND THEN
    -- Only the same request again is a repeat; the same reference with another amount is a different request.
    RETURN jsonb_build_object('result', CASE WHEN kept = round(p_amount, 2) THEN 'replayed' ELSE 'mismatch' END);
  END IF;
  SELECT COALESCE(SUM(amount), 0) INTO used FROM public.rails_key_spends WHERE key_id = p_key AND created_at >= p_since;
  IF used + p_amount > p_cap THEN RETURN jsonb_build_object('result', 'over', 'used', used); END IF;
  INSERT INTO public.rails_key_spends(key_id, ref, amount) VALUES (p_key, p_ref, round(p_amount, 2));
  RETURN jsonb_build_object('result', 'reserved', 'used', used + p_amount);
END $$;
REVOKE ALL ON FUNCTION public.rails_key_reserve_spend(uuid, text, numeric, numeric, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rails_key_reserve_spend(uuid, text, numeric, numeric, timestamptz) TO service_role;