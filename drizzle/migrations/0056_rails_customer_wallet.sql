ALTER TABLE public.rails_partners ADD COLUMN IF NOT EXISTS blocked_products text[] NOT NULL DEFAULT '{}';
ALTER TABLE public.rails_collections ADD COLUMN IF NOT EXISTS fee numeric(20,2) NOT NULL DEFAULT 0;
ALTER TABLE public.rails_collections ADD COLUMN IF NOT EXISTS wallet boolean NOT NULL DEFAULT false;
ALTER TABLE public.rails_collections ADD CONSTRAINT rails_collections_fee_check CHECK (fee >= 0 AND fee < amount);

CREATE OR REPLACE FUNCTION public.confirm_rails_collection(p_collection uuid, p_session text, p_amount numeric, p_paid_at timestamp with time zone)
 RETURNS rails_collection_receipts
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE c public.rails_collections; r public.rails_collection_receipts; tx uuid; why text;
BEGIN
 SELECT * INTO c FROM public.rails_collections WHERE id=p_collection FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'collection_not_found'; END IF;
 SELECT * INTO r FROM public.rails_collection_receipts WHERE session_id=p_session;
 IF FOUND THEN
   IF r.collection_id <> p_collection THEN RAISE EXCEPTION 'session_conflict'; END IF;
   RETURN r;
 END IF;
 why := CASE WHEN c.status='succeeded' THEN 'additional_payment' WHEN p_amount<>c.amount THEN 'amount_mismatch' ELSE NULL END;
 IF why IS NULL THEN
 INSERT INTO public.rails_transactions(partner_id,customer_id,kind,provider,provider_ref,idempotency_key,currency,amount,fee,partner_share,platform_share,status,details)
 VALUES(c.partner_id,c.customer_id,'virtual_account','safehaven',p_session,'collection:'||c.id,'ngn',p_amount,c.fee,0,c.fee,'successful',
   jsonb_build_object('collection_id',c.id,'external_reference',c.external_reference,'source','verified_collection')
   || CASE WHEN c.wallet THEN jsonb_build_object('funding','wallet','fee_collection','collected') ELSE '{}'::jsonb END) RETURNING id INTO tx;
 UPDATE public.rails_collections SET status='succeeded',paid_at=p_paid_at WHERE id=c.id;
 END IF;
 INSERT INTO public.rails_collection_receipts(collection_id,session_id,amount,status,reason,transaction_id,paid_at)
 VALUES(c.id,p_session,p_amount,CASE WHEN why IS NULL THEN 'succeeded' ELSE 'review' END,why,tx,p_paid_at) RETURNING * INTO r;
 RETURN r;
END $function$;

-- Spendable naira in a customer's wallet: confirmed loads and money received, less everything spent or still held.
CREATE OR REPLACE FUNCTION public.rails_wallet_balance(p_customer uuid)
 RETURNS numeric
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  SELECT COALESCE(SUM(CASE
    WHEN kind IN ('virtual_account','wallet_receipt') THEN CASE WHEN status = 'successful' THEN amount - fee ELSE 0 END
    WHEN status <> 'failed' THEN -(amount + fee)
    ELSE 0 END), 0)
  FROM public.rails_transactions
  WHERE customer_id = p_customer AND currency = 'ngn' AND details->>'funding' = 'wallet';
$function$;

-- What counts against a wallet's limit: its balance, money on its way in, and loads still waiting to be paid.
CREATE OR REPLACE FUNCTION public.rails_wallet_committed(p_customer uuid)
 RETURNS numeric
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  SELECT public.rails_wallet_balance(p_customer)
    + COALESCE((SELECT SUM(amount) FROM public.rails_transactions
        WHERE customer_id = p_customer AND currency = 'ngn' AND kind = 'wallet_receipt' AND status = 'pending' AND details->>'funding' = 'wallet'), 0)
    + COALESCE((SELECT SUM(amount) FROM public.rails_collections
        WHERE customer_id = p_customer AND wallet
          AND ((status = 'pending' AND expires_at > now()) OR (status IN ('provisioning','unknown') AND created_at > now() - interval '1 day'))), 0);
$function$;

-- Wallet to wallet: the sender's held row and the receiver's credit are closed together, once.
CREATE OR REPLACE FUNCTION public.rails_wallet_settle_transfer(p_partner uuid, p_tx uuid, p_to uuid, p_cap numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE t public.rails_transactions; r uuid; v numeric; a uuid; b uuid;
BEGIN
  SELECT * INTO t FROM public.rails_transactions WHERE id = p_tx AND partner_id = p_partner FOR UPDATE;
  IF NOT FOUND OR t.kind <> 'wallet_transfer' OR t.customer_id IS NULL OR t.details->>'funding' IS DISTINCT FROM 'wallet' THEN
    RETURN jsonb_build_object('result', 'not_found');
  END IF;
  IF t.status = 'successful' THEN RETURN jsonb_build_object('result', 'already', 'receipt_id', t.details->>'receipt_id'); END IF;
  IF t.status <> 'pending' THEN RETURN jsonb_build_object('result', 'closed'); END IF;
  IF t.customer_id = p_to OR NOT EXISTS (SELECT 1 FROM public.rails_customers WHERE id = p_to AND partner_id = p_partner AND NOT pooled) THEN
    RETURN jsonb_build_object('result', 'not_found');
  END IF;
  -- Both wallets are locked in a fixed order so two transfers crossing each other cannot deadlock.
  a := LEAST(t.customer_id, p_to); b := GREATEST(t.customer_id, p_to);
  PERFORM pg_advisory_xact_lock(hashtextextended(a::text, 4212));
  PERFORM pg_advisory_xact_lock(hashtextextended(b::text, 4212));
  IF public.rails_wallet_balance(t.customer_id) < 0 THEN
    UPDATE public.rails_transactions SET status = 'failed', fee = 0, partner_share = 0, platform_share = 0,
      details = details || jsonb_build_object('reason', 'insufficient_funds'), updated_at = now() WHERE id = t.id;
    RETURN jsonb_build_object('result', 'insufficient');
  END IF;
  IF p_cap IS NOT NULL THEN
    v := public.rails_wallet_committed(p_to);
    IF v + t.amount > p_cap THEN
      UPDATE public.rails_transactions SET status = 'failed', fee = 0, partner_share = 0, platform_share = 0,
        details = details || jsonb_build_object('reason', 'recipient_limit'), updated_at = now() WHERE id = t.id;
      RETURN jsonb_build_object('result', 'recipient_limit', 'room', GREATEST(p_cap - v, 0));
    END IF;
  END IF;
  INSERT INTO public.rails_transactions(partner_id, customer_id, kind, provider, idempotency_key, currency, amount, fee, partner_share, platform_share, status, details)
  VALUES (p_partner, p_to, 'wallet_receipt', 'ledger', t.idempotency_key || ':in', 'ngn', t.amount, 0, 0, 0, 'successful',
    jsonb_build_object('funding', 'wallet', 'from_customer', t.customer_id, 'transfer_id', t.id, 'narration', t.details->>'narration'))
  RETURNING id INTO r;
  UPDATE public.rails_transactions SET status = 'successful',
    details = details || jsonb_build_object('receipt_id', r, 'fee_collection', 'collected'), updated_at = now() WHERE id = t.id;
  RETURN jsonb_build_object('result', 'done', 'receipt_id', r);
END $function$;

REVOKE ALL ON FUNCTION public.rails_wallet_balance(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rails_wallet_committed(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rails_wallet_settle_transfer(uuid, uuid, uuid, numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rails_wallet_balance(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.rails_wallet_committed(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.rails_wallet_settle_transfer(uuid, uuid, uuid, numeric) TO service_role;