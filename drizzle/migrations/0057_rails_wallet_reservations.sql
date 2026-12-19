CREATE OR REPLACE FUNCTION public.rails_wallet_committed(p_customer uuid) RETURNS numeric LANGUAGE sql STABLE SET search_path=public AS $$
 SELECT public.rails_wallet_balance(p_customer)
 + COALESCE((SELECT SUM(CASE WHEN kind='wallet_receipt' THEN amount ELSE amount+fee END) FROM public.rails_transactions WHERE customer_id=p_customer AND currency='ngn' AND status='pending' AND details->>'funding'='wallet'),0)
 + COALESCE((SELECT SUM(amount-fee) FROM public.rails_collections WHERE customer_id=p_customer AND wallet AND status IN ('pending','provisioning','unknown')),0);
$$;
CREATE OR REPLACE FUNCTION public.rails_wallet_reservation_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE cap numeric; used numeric; is_wallet boolean;
BEGIN
 IF TG_TABLE_NAME='rails_collections' THEN
  IF NOT NEW.wallet THEN RETURN NEW; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.customer_id::text,4212));
  SELECT COALESCE((r.rule->>'max_balance_ngn')::numeric,100000) INTO cap FROM public.rails_customers c LEFT JOIN public.rails_level_rules r ON r.level=CASE WHEN c.safehaven_account_number IS NULL THEN 0 ELSE c.kyc_level END WHERE c.id=NEW.customer_id AND c.partner_id=NEW.partner_id AND NOT c.pooled;
  IF NOT FOUND THEN RAISE EXCEPTION 'wallet_customer_not_found'; END IF;
  IF EXISTS(SELECT 1 FROM public.rails_customers WHERE id=NEW.customer_id AND safehaven_account_number IS NULL) THEN cap:=LEAST(cap,100000); END IF;
  used:=public.rails_wallet_committed(NEW.customer_id);
  IF NEW.amount<=NEW.fee OR NEW.fee<0 THEN RAISE EXCEPTION 'invalid_wallet_amount'; END IF;
  IF used+NEW.amount-NEW.fee>cap THEN RAISE EXCEPTION 'wallet_limit_exceeded'; END IF;
 ELSE
  IF NEW.details->>'funding' IS DISTINCT FROM 'wallet' THEN RETURN NEW; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.customer_id::text,4212));
  IF NEW.kind NOT IN ('virtual_account','wallet_receipt') AND NEW.status<>'failed' AND public.rails_wallet_balance(NEW.customer_id)<NEW.amount+NEW.fee THEN RAISE EXCEPTION 'insufficient_wallet_funds'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER rails_wallet_collection_guard BEFORE INSERT ON public.rails_collections FOR EACH ROW EXECUTE FUNCTION public.rails_wallet_reservation_guard();
CREATE TRIGGER rails_wallet_debit_guard BEFORE INSERT ON public.rails_transactions FOR EACH ROW EXECUTE FUNCTION public.rails_wallet_reservation_guard();
CREATE OR REPLACE FUNCTION public.rails_reserve_wallet_transfer(p_partner uuid,p_from uuid,p_to uuid,p_key text,p_amount numeric,p_fee numeric,p_route text,p_hash text,p_narration text,p_cap numeric) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE t public.rails_transactions; receipt uuid; fromwallet boolean; towallet boolean;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(LEAST(p_from,p_to)::text,4212));
 PERFORM pg_advisory_xact_lock(hashtextextended(GREATEST(p_from,p_to)::text,4212));
 SELECT * INTO t FROM public.rails_transactions WHERE partner_id=p_partner AND idempotency_key=p_key;
 IF FOUND THEN
  IF t.kind<>'wallet_transfer' OR t.details->>'request_hash' IS DISTINCT FROM p_hash THEN RETURN jsonb_build_object('result','conflict'); END IF;
  RETURN jsonb_build_object('result','replayed','transaction',to_jsonb(t));
 END IF;
 IF p_from=p_to OR p_amount<=0 OR p_fee<0 OR p_route NOT IN ('ledger','bank','bank_to_wallet','wallet_to_bank') THEN RETURN jsonb_build_object('result','invalid'); END IF;
 IF (SELECT count(*) FROM public.rails_customers WHERE partner_id=p_partner AND id IN (p_from,p_to) AND NOT pooled)<>2 THEN RETURN jsonb_build_object('result','not_found'); END IF;
 fromwallet:=p_route IN ('ledger','wallet_to_bank'); towallet:=p_route IN ('ledger','bank_to_wallet');
 IF fromwallet AND public.rails_wallet_balance(p_from)<p_amount+p_fee THEN RETURN jsonb_build_object('result','insufficient'); END IF;
 IF towallet AND p_cap IS NOT NULL AND public.rails_wallet_committed(p_to)+p_amount>p_cap THEN RETURN jsonb_build_object('result','recipient_limit'); END IF;
 INSERT INTO public.rails_transactions(partner_id,customer_id,kind,provider,idempotency_key,currency,amount,fee,partner_share,platform_share,status,details)
 VALUES(p_partner,p_from,'wallet_transfer',CASE WHEN p_route='ledger' THEN 'ledger' ELSE 'safehaven' END,p_key,'ngn',p_amount,p_fee,p_fee,0,'pending',jsonb_build_object('funding',CASE WHEN fromwallet THEN 'wallet' ELSE 'account' END,'to_customer',p_to,'route',p_route,'request_hash',p_hash,'narration',p_narration)) RETURNING * INTO t;
 IF towallet THEN
 INSERT INTO public.rails_transactions(partner_id,customer_id,kind,provider,idempotency_key,currency,amount,fee,partner_share,platform_share,status,details)
 VALUES(p_partner,p_to,'wallet_receipt','ledger',p_key||':in','ngn',p_amount,0,0,0,'pending',jsonb_build_object('funding','wallet','from_customer',p_from,'transfer_id',t.id)) RETURNING id INTO receipt;
 UPDATE public.rails_transactions SET details=details||jsonb_build_object('receipt_id',receipt) WHERE id=t.id RETURNING * INTO t;
 END IF;
 RETURN jsonb_build_object('result','reserved','transaction',to_jsonb(t));
END $$;
CREATE OR REPLACE FUNCTION public.rails_close_wallet_transfer(p_partner uuid,p_tx uuid,p_status text,p_provider_ref text,p_collected boolean) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE t public.rails_transactions; receiver uuid;
BEGIN
 SELECT * INTO t FROM public.rails_transactions WHERE id=p_tx AND partner_id=p_partner AND kind='wallet_transfer';
 IF NOT FOUND THEN RETURN jsonb_build_object('result','not_found'); END IF;
 receiver:=(t.details->>'to_customer')::uuid;
 PERFORM pg_advisory_xact_lock(hashtextextended(LEAST(t.customer_id,receiver)::text,4212));
 PERFORM pg_advisory_xact_lock(hashtextextended(GREATEST(t.customer_id,receiver)::text,4212));
 SELECT * INTO t FROM public.rails_transactions WHERE id=p_tx FOR UPDATE;
 IF t.status<>'pending' THEN RETURN jsonb_build_object('result','replayed','transaction',to_jsonb(t)); END IF;
 IF p_status NOT IN ('successful','failed') THEN RETURN jsonb_build_object('result','invalid'); END IF;
 UPDATE public.rails_transactions SET status=p_status,provider_ref=COALESCE(p_provider_ref,provider_ref), fee=CASE WHEN p_status='failed' THEN 0 ELSE fee END,partner_share=CASE WHEN p_status='failed' THEN 0 ELSE partner_share END,details=details||jsonb_build_object('fee_collection',CASE WHEN p_collected THEN 'collected' ELSE 'unconfirmed' END),updated_at=now() WHERE id=t.id RETURNING * INTO t;
 UPDATE public.rails_transactions SET status=p_status,updated_at=now() WHERE id=(t.details->>'receipt_id')::uuid AND partner_id=p_partner AND status='pending';
 RETURN jsonb_build_object('result','done','transaction',to_jsonb(t));
END $$;
REVOKE ALL ON FUNCTION public.rails_wallet_reservation_guard() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.rails_reserve_wallet_transfer(uuid,uuid,uuid,text,numeric,numeric,text,text,text,numeric) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.rails_close_wallet_transfer(uuid,uuid,text,text,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.rails_reserve_wallet_transfer(uuid,uuid,uuid,text,numeric,numeric,text,text,text,numeric),public.rails_close_wallet_transfer(uuid,uuid,text,text,boolean) TO service_role;