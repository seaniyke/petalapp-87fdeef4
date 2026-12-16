-- A business's collected earnings for the last 7 days (week 0) and the 7 before (week 1), by product and currency.
CREATE OR REPLACE FUNCTION public.rails_partner_weeks(p_partner uuid)
RETURNS TABLE(week integer, kind text, currency text, tx_count bigint, partner_share numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN t.created_at >= now() - interval '7 days' THEN 0 ELSE 1 END AS week,
         t.kind, t.currency, count(*) AS tx_count,
         coalesce(sum(CASE WHEN t.details->>'fee_collection' = 'collected' THEN t.partner_share ELSE 0 END
           + CASE WHEN t.details->'commission'->>'partner_share' ~ '^[0-9]+(\.[0-9]+)?$'
                   AND (t.details->>'fee_collection' = 'collected' OR t.details->'commission'->>'source' = 'provider_reported')
                  THEN (t.details->'commission'->>'partner_share')::numeric ELSE 0 END), 0) AS partner_share
  FROM rails_transactions t
  WHERE t.partner_id = p_partner AND t.status = 'successful' AND t.created_at >= now() - interval '14 days'
  GROUP BY 1, 2, 3
$$;
REVOKE EXECUTE ON FUNCTION public.rails_partner_weeks(uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rails_partner_weeks(uuid) TO service_role;