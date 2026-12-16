CREATE OR REPLACE FUNCTION public.rails_partner_wallet(p_partner uuid)
RETURNS TABLE (currency text, earned numeric, paid_out numeric, pending numeric, available numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH e AS (
    SELECT t.currency,
           sum(CASE WHEN t.details->>'fee_collection' = 'collected' THEN t.partner_share ELSE 0 END
             + CASE WHEN t.details->'commission'->>'partner_share' ~ '^[0-9]+(\.[0-9]+)?$'
                     AND (t.details->>'fee_collection' = 'collected' OR t.details->'commission'->>'source' = 'provider_reported')
                    THEN (t.details->'commission'->>'partner_share')::numeric ELSE 0 END) AS earned
    FROM rails_transactions t
    WHERE t.partner_id = p_partner AND t.status = 'successful'
    GROUP BY t.currency
  ), o AS (
    SELECT y.currency,
           coalesce(sum(y.amount + y.fee) FILTER (WHERE y.status = 'successful'), 0) AS paid,
           coalesce(sum(y.amount + y.fee) FILTER (WHERE y.status = 'pending'), 0) AS pending
    FROM rails_partner_payouts y
    WHERE y.partner_id = p_partner
    GROUP BY y.currency
  )
  SELECT coalesce(e.currency, o.currency),
         coalesce(e.earned, 0), coalesce(o.paid, 0), coalesce(o.pending, 0),
         coalesce(e.earned, 0) - coalesce(o.paid, 0) - coalesce(o.pending, 0)
  FROM e FULL JOIN o ON o.currency = e.currency
$$;
REVOKE ALL ON FUNCTION public.rails_partner_wallet(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rails_partner_wallet(uuid) TO service_role;

UPDATE public.rails_fee_defaults SET rule = jsonb_set(rule, '{flat}', '"2.50"'), updated_at = now()
WHERE operation = 'usd_card_issuance' AND rule->>'flat' = '2';