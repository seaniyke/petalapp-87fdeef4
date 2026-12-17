CREATE OR REPLACE FUNCTION public.rails_partner_credit_summary(p_partner uuid)
RETURNS TABLE (balance numeric, added numeric, used numeric, used_month numeric)
LANGUAGE sql
STABLE
SET search_path TO 'public'
AS $$
  SELECT COALESCE(SUM(amount_usd), 0),
         COALESCE(SUM(amount_usd) FILTER (WHERE kind = 'topup' AND amount_usd > 0), 0),
         COALESCE(-SUM(amount_usd) FILTER (WHERE amount_usd < 0), 0),
         COALESCE(-SUM(amount_usd) FILTER (WHERE amount_usd < 0 AND created_at >= date_trunc('month', now())), 0)
  FROM public.rails_partner_credits WHERE partner_id = p_partner;
$$;
REVOKE EXECUTE ON FUNCTION public.rails_partner_credit_summary(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rails_partner_credit_summary(uuid) TO service_role;