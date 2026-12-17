CREATE OR REPLACE FUNCTION public.rails_partner_earnings(p_partner uuid, p_from timestamptz DEFAULT NULL, p_to timestamptz DEFAULT NULL)
 RETURNS TABLE(kind text, currency text, tx_count bigint, volume numeric, fee_share numeric, commission_share numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT t.kind, t.currency, count(*) AS tx_count, coalesce(sum(t.amount), 0) AS volume,
         coalesce(sum(CASE WHEN t.details->>'fee_collection' = 'collected' THEN t.partner_share ELSE 0 END), 0) AS fee_share,
         coalesce(sum(CASE WHEN t.details->'commission'->>'partner_share' ~ '^[0-9]+(\.[0-9]+)?$'
                   AND (t.details->>'fee_collection' = 'collected' OR t.details->'commission'->>'source' = 'provider_reported')
                  THEN (t.details->'commission'->>'partner_share')::numeric ELSE 0 END), 0) AS commission_share
  FROM rails_transactions t
  WHERE t.partner_id = p_partner AND t.status = 'successful'
    AND (p_from IS NULL OR t.created_at >= p_from) AND (p_to IS NULL OR t.created_at < p_to)
  GROUP BY t.kind, t.currency
$function$;
REVOKE ALL ON FUNCTION public.rails_partner_earnings(uuid, timestamptz, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rails_partner_earnings(uuid, timestamptz, timestamptz) TO service_role;

ALTER TABLE public.rails_partners ADD COLUMN IF NOT EXISTS email_from text, ADD COLUMN IF NOT EXISTS email_key text;
COMMENT ON COLUMN public.rails_partners.email_key IS 'The business''s own Resend key, encrypted. Never returned to a page.';