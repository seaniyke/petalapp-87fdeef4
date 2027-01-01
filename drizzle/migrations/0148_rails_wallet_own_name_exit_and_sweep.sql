ALTER TABLE public.rails_collection_receipts ADD COLUMN IF NOT EXISTS payer jsonb;

UPDATE public.rails_level_rules
SET rule = jsonb_set(rule, '{products}', (rule->'products') || '["own_bank_withdrawal"]'::jsonb)
WHERE jsonb_typeof(rule->'products') = 'array' AND NOT (rule->'products') ? 'own_bank_withdrawal';

CREATE INDEX IF NOT EXISTS rails_transactions_wallet_rows_idx ON public.rails_transactions (customer_id) WHERE currency = 'ngn' AND (details->>'funding') = 'wallet';
CREATE UNIQUE INDEX IF NOT EXISTS rails_wallet_withdrawal_one_in_flight ON public.rails_transactions (customer_id) WHERE kind = 'wallet_withdrawal' AND status = 'pending';

CREATE OR REPLACE FUNCTION public.rails_customer_name_lock() RETURNS trigger
LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN
  IF (NEW.first_name IS DISTINCT FROM OLD.first_name OR NEW.last_name IS DISTINCT FROM OLD.last_name)
     AND EXISTS (SELECT 1 FROM public.rails_transactions WHERE customer_id = OLD.id AND currency = 'ngn' AND details->>'funding' = 'wallet')
  THEN RAISE EXCEPTION 'customer_name_locked'; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS rails_customer_name_lock ON public.rails_customers;
CREATE TRIGGER rails_customer_name_lock BEFORE UPDATE OF first_name, last_name ON public.rails_customers
FOR EACH ROW EXECUTE FUNCTION public.rails_customer_name_lock();

CREATE OR REPLACE FUNCTION public.rails_reserve_wallet_withdrawal(p_partner uuid, p_customer uuid, p_key text, p_amount numeric, p_fee numeric, p_hash text, p_details jsonb, p_day_cap numeric, p_since timestamptz)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE t public.rails_transactions; v_balance numeric; v_amount numeric; v_out numeric; v_id uuid := gen_random_uuid();
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(p_customer::text, 4212));
  SELECT * INTO t FROM public.rails_transactions WHERE partner_id = p_partner AND idempotency_key = p_key;
  IF FOUND THEN
    IF t.kind <> 'wallet_withdrawal' OR t.customer_id <> p_customer OR (t.details->>'request_hash' IS NOT NULL AND t.details->>'request_hash' IS DISTINCT FROM p_hash) THEN
      RETURN jsonb_build_object('result', 'conflict');
    END IF;
    RETURN jsonb_build_object('result', 'replayed', 'transaction', to_jsonb(t));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.rails_customers WHERE id = p_customer AND partner_id = p_partner AND NOT pooled) THEN RETURN jsonb_build_object('result', 'not_found'); END IF;
  IF p_fee IS NULL OR p_fee < 0 OR (p_amount IS NOT NULL AND p_amount <= 0) THEN RETURN jsonb_build_object('result', 'invalid'); END IF;
  IF EXISTS (SELECT 1 FROM public.rails_transactions WHERE customer_id = p_customer AND kind = 'wallet_withdrawal' AND status = 'pending') THEN RETURN jsonb_build_object('result', 'in_flight'); END IF;
  v_balance := public.rails_wallet_balance(p_customer);
  v_amount := COALESCE(p_amount, v_balance - p_fee);
  IF v_amount <= 0 THEN RETURN jsonb_build_object('result', 'empty'); END IF;
  IF v_balance < v_amount + p_fee THEN RETURN jsonb_build_object('result', 'insufficient'); END IF;
  IF p_day_cap IS NOT NULL THEN
    SELECT COALESCE(SUM(amount), 0) INTO v_out FROM public.rails_transactions
    WHERE customer_id = p_customer AND kind = 'wallet_withdrawal' AND status <> 'failed' AND details->>'destination' = 'external_bank' AND created_at >= p_since;
    IF v_out + v_amount > p_day_cap THEN RETURN jsonb_build_object('result', 'daily_limit'); END IF;
  END IF;
  INSERT INTO public.rails_transactions (id, partner_id, customer_id, kind, provider, idempotency_key, provider_ref, currency, amount, fee, partner_share, platform_share, status, details)
  VALUES (v_id, p_partner, p_customer, 'wallet_withdrawal', 'safehaven', p_key, 'wallet-bank-' || v_id, 'ngn', v_amount, p_fee, 0, p_fee, 'pending',
    COALESCE(p_details, '{}'::jsonb) || jsonb_build_object('funding', 'wallet', 'request_hash', p_hash, 'provider_reference', 'wallet-bank-' || v_id, 'payout', 'queued'))
  RETURNING * INTO t;
  RETURN jsonb_build_object('result', 'reserved', 'transaction', to_jsonb(t));
END $$;

CREATE OR REPLACE FUNCTION public.rails_close_wallet_withdrawal(p_tx uuid, p_status text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE t public.rails_transactions;
BEGIN
  IF p_status NOT IN ('successful', 'failed') THEN RETURN NULL; END IF;
  SELECT * INTO t FROM public.rails_transactions WHERE id = p_tx AND kind = 'wallet_withdrawal';
  IF NOT FOUND THEN RETURN NULL; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(t.customer_id::text, 4212));
  SELECT * INTO t FROM public.rails_transactions WHERE id = p_tx FOR UPDATE;
  IF t.status <> 'pending' THEN RETURN to_jsonb(t); END IF;
  UPDATE public.rails_transactions SET status = p_status,
    fee = CASE WHEN p_status = 'failed' THEN 0 ELSE fee END,
    platform_share = CASE WHEN p_status = 'failed' THEN 0 ELSE platform_share END,
    details = details || jsonb_build_object('payout', 'done') || CASE WHEN p_status = 'successful' AND fee > 0 THEN jsonb_build_object('fee_collection', 'collected') ELSE '{}'::jsonb END,
    updated_at = now()
  WHERE id = t.id RETURNING * INTO t;
  RETURN to_jsonb(t);
END $$;

CREATE OR REPLACE FUNCTION public.rails_wallets_to_sweep(p_limit integer)
RETURNS TABLE (customer_id uuid) LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT c.id FROM public.rails_customers c
  WHERE c.safehaven_account_number IS NOT NULL AND NOT c.pooled AND c.held_at IS NULL
    AND EXISTS (SELECT 1 FROM public.rails_transactions t WHERE t.customer_id = c.id AND t.currency = 'ngn' AND t.details->>'funding' = 'wallet')
    AND NOT EXISTS (SELECT 1 FROM public.rails_transactions t WHERE t.customer_id = c.id AND t.kind = 'wallet_withdrawal'
      AND (t.status = 'pending' OR (t.status = 'failed' AND t.updated_at > now() - interval '1 hour')))
    AND public.rails_wallet_balance(c.id) > 0
  LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 10), 50));
$$;

REVOKE ALL ON FUNCTION public.rails_reserve_wallet_withdrawal(uuid, uuid, text, numeric, numeric, text, jsonb, numeric, timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rails_close_wallet_withdrawal(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rails_wallets_to_sweep(integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rails_customer_name_lock() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rails_reserve_wallet_withdrawal(uuid, uuid, text, numeric, numeric, text, jsonb, numeric, timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.rails_close_wallet_withdrawal(uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.rails_wallets_to_sweep(integer) TO service_role;