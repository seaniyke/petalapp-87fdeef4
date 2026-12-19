CREATE OR REPLACE FUNCTION public.rails_reserve_daily_transfer(p_partner uuid,p_customer uuid,p_key text,p_amount numeric,p_cap numeric,p_since timestamptz) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_spent numeric;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(p_customer::text,4211));
 IF EXISTS(SELECT 1 FROM public.rails_transfer_holds WHERE partner_id=p_partner AND idempotency_key=p_key AND customer_id=p_customer AND released_at IS NULL AND amount=p_amount) THEN RETURN jsonb_build_object('ok',true,'spent',0); END IF;
 SELECT COALESCE(SUM(a),0) INTO v_spent FROM(
 SELECT t.amount AS a FROM public.rails_transactions t WHERE t.customer_id=p_customer AND t.kind IN ('bank_transfer','wallet_transfer') AND t.status<>'failed' AND t.created_at>=p_since
 UNION ALL SELECT h.amount FROM public.rails_transfer_holds h WHERE h.customer_id=p_customer AND h.released_at IS NULL AND h.created_at>=p_since AND NOT(h.partner_id=p_partner AND h.idempotency_key=p_key) AND NOT EXISTS(SELECT 1 FROM public.rails_transactions t WHERE t.partner_id=h.partner_id AND t.idempotency_key=h.idempotency_key)) x;
 IF v_spent+p_amount>p_cap THEN RETURN jsonb_build_object('ok',false,'spent',v_spent); END IF;
 INSERT INTO public.rails_transfer_holds(partner_id,idempotency_key,customer_id,amount) VALUES(p_partner,p_key,p_customer,p_amount) ON CONFLICT(partner_id,idempotency_key) DO UPDATE SET customer_id=EXCLUDED.customer_id,amount=EXCLUDED.amount,created_at=now(),released_at=NULL;
 RETURN jsonb_build_object('ok',true,'spent',v_spent);
END $$;