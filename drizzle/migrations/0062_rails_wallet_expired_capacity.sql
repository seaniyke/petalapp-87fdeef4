ALTER TABLE public.rails_collections ADD COLUMN capacity_released_at timestamptz;
CREATE OR REPLACE FUNCTION public.rails_wallet_committed(p_customer uuid) RETURNS numeric LANGUAGE sql STABLE SET search_path=public AS $$
 SELECT public.rails_wallet_balance(p_customer)
 + COALESCE((SELECT SUM(CASE WHEN kind='wallet_receipt' THEN amount ELSE amount+fee END) FROM public.rails_transactions WHERE customer_id=p_customer AND currency='ngn' AND status='pending' AND details->>'funding'='wallet'),0)
 + COALESCE((SELECT SUM(amount-fee) FROM public.rails_collections WHERE customer_id=p_customer AND wallet AND capacity_released_at IS NULL AND status IN ('pending','provisioning','unknown')),0);
$$;
CREATE OR REPLACE FUNCTION public.confirm_rails_collection(p_collection uuid,p_session text,p_amount numeric,p_paid_at timestamptz) RETURNS public.rails_collection_receipts LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE c public.rails_collections; r public.rails_collection_receipts; tx uuid; why text; cap numeric; used numeric;
BEGIN
 SELECT * INTO c FROM public.rails_collections WHERE id=p_collection FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'collection_not_found'; END IF;
 SELECT * INTO r FROM public.rails_collection_receipts WHERE session_id=p_session;
 IF FOUND THEN IF r.collection_id<>p_collection THEN RAISE EXCEPTION 'session_conflict'; END IF; RETURN r; END IF;
 why:=CASE WHEN c.status='succeeded' THEN 'additional_payment' WHEN p_amount<>c.amount THEN 'amount_mismatch' ELSE NULL END;
 IF c.wallet AND why IS NULL THEN
  PERFORM pg_advisory_xact_lock(hashtextextended(c.customer_id::text,4212));
  SELECT COALESCE((rule->>'max_balance_ngn')::numeric,100000) INTO cap FROM public.rails_level_rules WHERE level=0;
  cap:=LEAST(COALESCE(cap,100000),100000);
  used:=public.rails_wallet_committed(c.customer_id)-CASE WHEN c.capacity_released_at IS NULL AND c.status IN ('pending','provisioning','unknown') THEN c.amount-c.fee ELSE 0 END;
  IF used+p_amount-c.fee>cap THEN why:='wallet_limit_exceeded'; END IF;
 END IF;
 IF why IS NULL THEN
  INSERT INTO public.rails_transactions(partner_id,customer_id,kind,provider,provider_ref,idempotency_key,currency,amount,fee,partner_share,platform_share,status,details)
  VALUES(c.partner_id,c.customer_id,'virtual_account','safehaven',p_session,'collection:'||c.id,'ngn',p_amount,c.fee,0,c.fee,'successful',jsonb_build_object('collection_id',c.id,'external_reference',c.external_reference,'source','verified_collection')||CASE WHEN c.wallet THEN jsonb_build_object('funding','wallet','fee_collection','collected') ELSE '{}'::jsonb END) RETURNING id INTO tx;
  UPDATE public.rails_collections SET status='succeeded',paid_at=p_paid_at WHERE id=c.id;
 END IF;
 INSERT INTO public.rails_collection_receipts(collection_id,session_id,amount,status,reason,transaction_id,paid_at) VALUES(c.id,p_session,p_amount,CASE WHEN why IS NULL THEN 'succeeded' ELSE 'review' END,why,tx,p_paid_at) RETURNING * INTO r;
 RETURN r;
END $$;
CREATE OR REPLACE FUNCTION public.rails_release_unused_transfer_hold(p_partner uuid,p_customer uuid,p_key text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(p_customer::text,4211));
 UPDATE public.rails_transfer_holds h SET released_at=now() WHERE h.partner_id=p_partner AND h.customer_id=p_customer AND h.idempotency_key=p_key AND NOT EXISTS(SELECT 1 FROM public.rails_transactions t WHERE t.partner_id=p_partner AND t.idempotency_key=p_key);
END $$;
REVOKE ALL ON FUNCTION public.rails_release_unused_transfer_hold(uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.rails_release_unused_transfer_hold(uuid,uuid,text) TO service_role;