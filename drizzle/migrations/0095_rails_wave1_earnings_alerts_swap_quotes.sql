-- 1. One rule for what a business has earned from a payment.
CREATE OR REPLACE FUNCTION public.rails_tx_fee_earned(t public.rails_transactions) RETURNS numeric
 LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT CASE WHEN t.status = 'successful' AND t.details->>'fee_collection' = 'collected' THEN coalesce(t.partner_share, 0) ELSE 0 END
$$;
CREATE OR REPLACE FUNCTION public.rails_tx_commission_earned(t public.rails_transactions) RETURNS numeric
 LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT CASE WHEN t.status = 'successful'
               AND t.details->'commission'->>'partner_share' ~ '^[0-9]+(\.[0-9]+)?$'
               AND (t.details->>'fee_collection' = 'collected' OR t.details->'commission'->>'source' = 'provider_reported')
              THEN (t.details->'commission'->>'partner_share')::numeric ELSE 0 END
$$;
REVOKE ALL ON FUNCTION public.rails_tx_fee_earned(public.rails_transactions) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rails_tx_commission_earned(public.rails_transactions) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rails_tx_fee_earned(public.rails_transactions) TO service_role;
GRANT EXECUTE ON FUNCTION public.rails_tx_commission_earned(public.rails_transactions) TO service_role;

CREATE OR REPLACE FUNCTION public.rails_partner_earnings(p_partner uuid, p_from timestamptz DEFAULT NULL, p_to timestamptz DEFAULT NULL)
 RETURNS TABLE(kind text, currency text, tx_count bigint, volume numeric, fee_share numeric, commission_share numeric)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT t.kind, t.currency, count(*) AS tx_count, coalesce(sum(t.amount), 0) AS volume,
         coalesce(sum(public.rails_tx_fee_earned(t)), 0) AS fee_share,
         coalesce(sum(public.rails_tx_commission_earned(t)), 0) AS commission_share
  FROM rails_transactions t
  WHERE t.partner_id = p_partner AND t.status = 'successful'
    AND (p_from IS NULL OR t.created_at >= p_from) AND (p_to IS NULL OR t.created_at < p_to)
  GROUP BY t.kind, t.currency
$function$;

CREATE OR REPLACE FUNCTION public.rails_partner_wallet(p_partner uuid)
 RETURNS TABLE(currency text, earned numeric, paid_out numeric, pending numeric, available numeric)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  WITH e AS (
    SELECT t.currency, sum(public.rails_tx_fee_earned(t) + public.rails_tx_commission_earned(t)) AS earned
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
$function$;

CREATE OR REPLACE FUNCTION public.rails_partner_weeks(p_partner uuid)
 RETURNS TABLE(week integer, kind text, currency text, tx_count bigint, partner_share numeric)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT CASE WHEN t.created_at >= now() - interval '7 days' THEN 0 ELSE 1 END AS week,
         t.kind, t.currency, count(*) AS tx_count,
         coalesce(sum(public.rails_tx_fee_earned(t) + public.rails_tx_commission_earned(t)), 0) AS partner_share
  FROM rails_transactions t
  WHERE t.partner_id = p_partner AND t.status = 'successful' AND t.created_at >= now() - interval '14 days'
  GROUP BY 1, 2, 3
$function$;

-- The owner's totals: settled payments by the same earnings rule, payments still on their way kept apart.
CREATE OR REPLACE FUNCTION public.rails_admin_statement(p_from timestamptz DEFAULT NULL, p_to timestamptz DEFAULT NULL)
 RETURNS TABLE(partner_id uuid, currency text, tx_count bigint, fee numeric, platform_share numeric, partner_fee_share numeric,
               partner_commission numeric, partner_not_collected numeric, pending_count bigint, pending_fee numeric,
               pending_partner_share numeric, pending_platform_share numeric)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT t.partner_id, t.currency,
         count(*) FILTER (WHERE t.status = 'successful'),
         coalesce(sum(t.fee) FILTER (WHERE t.status = 'successful'), 0),
         coalesce(sum(t.platform_share) FILTER (WHERE t.status = 'successful'), 0),
         coalesce(sum(public.rails_tx_fee_earned(t)), 0),
         coalesce(sum(public.rails_tx_commission_earned(t)), 0),
         coalesce(sum(t.partner_share - public.rails_tx_fee_earned(t)) FILTER (WHERE t.status = 'successful'), 0),
         count(*) FILTER (WHERE t.status = 'pending'),
         coalesce(sum(t.fee) FILTER (WHERE t.status = 'pending'), 0),
         coalesce(sum(t.partner_share) FILTER (WHERE t.status = 'pending'), 0),
         coalesce(sum(t.platform_share) FILTER (WHERE t.status = 'pending'), 0)
  FROM rails_transactions t
  WHERE t.status IN ('successful', 'pending')
    AND (p_from IS NULL OR t.created_at >= p_from) AND (p_to IS NULL OR t.created_at < p_to)
  GROUP BY t.partner_id, t.currency
$function$;
REVOKE ALL ON FUNCTION public.rails_admin_statement(timestamptz, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rails_admin_statement(timestamptz, timestamptz) TO service_role;

-- 2. One format for every kept payment alert.
CREATE OR REPLACE FUNCTION public.rails_tx_event_payload(t public.rails_transactions) RETURNS jsonb
 LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT jsonb_build_object('type', 'transaction.' || t.status, 'data',
    jsonb_build_object('id', t.id, 'customer_id', t.customer_id, 'idempotency_key', t.idempotency_key, 'kind', t.kind,
      'amount', t.amount::text, 'currency', t.currency, 'fee', t.fee::text, 'status', t.status, 'provider_ref', t.provider_ref,
      'created_at', t.created_at, 'updated_at', t.updated_at,
      'reason', CASE WHEN t.status = 'failed' THEN
        CASE WHEN t.details->>'alert_reason' IN ('Insufficient funds.', 'Invalid beneficiary account.', 'Provider timeout.', 'Destination bank unavailable.')
             THEN t.details->>'alert_reason' ELSE 'Provider rejected the transaction.' END
        ELSE NULL END,
      'transfer_id', CASE WHEN t.kind IN ('wallet_transfer', 'wallet_receipt', 'bank_transfer')
        THEN COALESCE(t.details->>'transfer_id', t.id::text) ELSE t.details->>'transfer_id' END)
    || CASE WHEN t.kind IN ('crypto_deposit', 'crypto_sell') AND jsonb_typeof(t.details->'public') = 'object'
            THEN jsonb_build_object('crypto', t.details->'public') ELSE '{}'::jsonb END)
$$;
REVOKE ALL ON FUNCTION public.rails_tx_event_payload(public.rails_transactions) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rails_tx_event_payload(public.rails_transactions) TO service_role;

CREATE OR REPLACE FUNCTION public.rails_wallet_enqueue_event() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $function$
DECLARE crypto boolean := NEW.kind IN ('crypto_deposit','crypto_sell');
BEGIN
  IF NEW.status NOT IN ('successful','failed') THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN
    IF NOT crypto THEN RETURN NEW; END IF;
  ELSE
    IF NEW.status IS NOT DISTINCT FROM OLD.status THEN RETURN NEW; END IF;
    IF NOT (crypto OR NEW.kind IN ('wallet_transfer','wallet_receipt') OR (NEW.kind = 'bank_transfer' AND NEW.details->>'bank_reservation' = 'true')) THEN RETURN NEW; END IF;
  END IF;
  INSERT INTO public.rails_wallet_events(partner_id, transaction_id, status, payload)
  VALUES (NEW.partner_id, NEW.id, NEW.status, public.rails_tx_event_payload(NEW))
  ON CONFLICT (transaction_id, status) DO NOTHING;
  RETURN NEW;
END $function$;
REVOKE ALL ON FUNCTION public.rails_wallet_enqueue_event() FROM PUBLIC, anon, authenticated;

-- Keeps the alert for a finished payment that no trigger queues (told once per payment and result).
CREATE OR REPLACE FUNCTION public.rails_enqueue_tx_event(p_tx uuid) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $function$
DECLARE t public.rails_transactions; n integer;
BEGIN
  SELECT * INTO t FROM public.rails_transactions WHERE id = p_tx;
  IF NOT FOUND OR t.status NOT IN ('successful','failed') THEN RETURN false; END IF;
  INSERT INTO public.rails_wallet_events(partner_id, transaction_id, status, payload)
  VALUES (t.partner_id, t.id, t.status, public.rails_tx_event_payload(t))
  ON CONFLICT (transaction_id, status) DO NOTHING;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n > 0;
END $function$;
REVOKE ALL ON FUNCTION public.rails_enqueue_tx_event(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rails_enqueue_tx_event(uuid) TO service_role;

-- 3. The fees shown on a swap quote, kept so the confirmation charges the same.
CREATE TABLE IF NOT EXISTS public.rails_swap_quotes (
  partner_id uuid NOT NULL REFERENCES public.rails_partners(id),
  quote_id text NOT NULL,
  customer_id uuid NOT NULL REFERENCES public.rails_customers(id),
  to_currency text NOT NULL,
  terms jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (partner_id, quote_id)
);
GRANT ALL ON public.rails_swap_quotes TO service_role;
ALTER TABLE public.rails_swap_quotes ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE public.rails_swap_quotes IS 'Fee terms fixed when a swap quote was shown. Server only.';