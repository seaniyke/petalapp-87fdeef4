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
 INSERT INTO public.rails_transactions(partner_id,customer_id,kind,provider,idempotency_key,currency,amount,fee,partner_share,platform_share,status,details)
 VALUES(p_partner,p_to,'wallet_receipt','ledger',p_key||':in','ngn',p_amount,0,0,0,'pending',jsonb_build_object('funding',CASE WHEN towallet THEN 'wallet' ELSE 'account' END,'from_customer',p_from,'transfer_id',t.id)) RETURNING id INTO receipt;
 UPDATE public.rails_transactions SET details=details||jsonb_build_object('receipt_id',receipt) WHERE id=t.id RETURNING * INTO t;
 RETURN jsonb_build_object('result','reserved','transaction',to_jsonb(t));
END $$;