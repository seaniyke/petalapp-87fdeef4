-- A part counts only when it is known to have passed (or was left for review on a check the owner approved): an
-- unknown never counts, exactly as evidenceOf in rails/levels.ts.
CREATE OR REPLACE FUNCTION public.rails_identity_proved(p_customer uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.rails_verifications v
    WHERE v.customer_id = p_customer AND v.status = 'verified'
      AND (SELECT bool_and(COALESCE(
             v.result->'checks'->>k = 'passed'
             OR (v.reason IS NOT DISTINCT FROM 'owner_approved' AND v.result->'checks'->>k = 'review'), false))
           FROM unnest(ARRAY['document','liveness','face_match','sanctions']) AS k) IS TRUE
  );
$$;

-- A paid deposit and rewards moved into a wallet are held to the same ceiling that let the deposit be asked for.
CREATE OR REPLACE FUNCTION public.confirm_rails_collection(p_collection uuid, p_session text, p_amount numeric, p_paid_at timestamp with time zone)
 RETURNS rails_collection_receipts
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE c public.rails_collections; r public.rails_collection_receipts; tx uuid; why text; cap numeric; used numeric;
BEGIN
 SELECT * INTO c FROM public.rails_collections WHERE id=p_collection FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'collection_not_found'; END IF;
 SELECT * INTO r FROM public.rails_collection_receipts WHERE session_id=p_session;
 IF FOUND THEN IF r.collection_id<>p_collection THEN RAISE EXCEPTION 'session_conflict'; END IF; RETURN r; END IF;
 why:=CASE WHEN c.status='succeeded' THEN 'additional_payment' WHEN p_amount<>c.amount THEN 'amount_mismatch' ELSE NULL END;
 IF c.wallet AND why IS NULL THEN
  PERFORM pg_advisory_xact_lock(hashtextextended(c.customer_id::text,4212));
  cap:=public.rails_wallet_cap(c.customer_id);
  used:=public.rails_wallet_committed(c.customer_id)-CASE WHEN c.capacity_released_at IS NULL AND c.status IN ('pending','provisioning','unknown') THEN c.amount-c.fee ELSE 0 END;
  IF cap IS NOT NULL AND used+p_amount-c.fee>cap THEN why:='wallet_limit_exceeded'; END IF;
 END IF;
 IF why IS NULL THEN
  INSERT INTO public.rails_transactions(partner_id,customer_id,kind,provider,provider_ref,idempotency_key,currency,amount,fee,partner_share,platform_share,status,details)
  VALUES(c.partner_id,c.customer_id,'virtual_account','safehaven',p_session,'collection:'||c.id,'ngn',p_amount,c.fee,0,c.fee,'successful',jsonb_build_object('collection_id',c.id,'external_reference',c.external_reference,'source','verified_collection')||CASE WHEN c.wallet THEN jsonb_build_object('funding','wallet','fee_collection','collected') ELSE '{}'::jsonb END) RETURNING id INTO tx;
  UPDATE public.rails_collections SET status='succeeded',paid_at=p_paid_at WHERE id=c.id;
 END IF;
 INSERT INTO public.rails_collection_receipts(collection_id,session_id,amount,status,reason,transaction_id,paid_at) VALUES(c.id,p_session,p_amount,CASE WHEN why IS NULL THEN 'succeeded' ELSE 'review' END,why,tx,p_paid_at) RETURNING * INTO r;
 RETURN r;
END $function$;

CREATE OR REPLACE FUNCTION public.rails_reward_redeem(p_partner uuid, p_customer uuid, p_key text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_c rails_customers; v_row rails_reward_redemptions; v_sum numeric; v_min numeric; v_dest text; v_cap numeric; v_used numeric;
BEGIN
  SELECT * INTO v_c FROM rails_customers WHERE id = p_customer AND partner_id = p_partner FOR UPDATE;
  IF NOT FOUND OR v_c.pooled THEN RETURN jsonb_build_object('error', 'customer_not_found'); END IF;
  SELECT * INTO v_row FROM rails_reward_redemptions WHERE partner_id = p_partner AND idempotency_key = p_key;
  IF FOUND THEN
    IF v_row.customer_id <> p_customer THEN RETURN jsonb_build_object('error', 'idempotency_conflict'); END IF;
    RETURN jsonb_build_object('redemption', to_jsonb(v_row), 'replayed', true);
  END IF;
  IF p_key IS NULL OR length(p_key) < 8 THEN RETURN jsonb_build_object('error', 'invalid_request'); END IF;
  IF v_c.held_at IS NOT NULL THEN RETURN jsonb_build_object('error', 'customer_held'); END IF;
  SELECT * INTO v_row FROM rails_reward_redemptions WHERE customer_id = p_customer AND status = 'pending' ORDER BY created_at DESC LIMIT 1;
  IF FOUND THEN RETURN jsonb_build_object('error', 'in_progress', 'redemption', to_jsonb(v_row)); END IF;
  v_dest := CASE WHEN v_c.safehaven_account_number IS NOT NULL THEN 'account' WHEN v_c.account_type = 'individual' THEN 'wallet' END;
  IF v_dest IS NULL THEN RETURN jsonb_build_object('error', 'no_balance_to_move_to'); END IF;
  SELECT coalesce(sum(amount), 0) INTO v_sum FROM (
    SELECT amount FROM rails_reward_entries WHERE customer_id = p_customer AND status = 'earned' AND available_at <= now() AND redemption_id IS NULL FOR UPDATE
  ) s;
  SELECT coalesce((SELECT min_redeem FROM rails_reward_programs WHERE partner_id = p_partner), 100) INTO v_min;
  IF v_sum <= 0 OR v_sum < v_min THEN RETURN jsonb_build_object('error', 'below_minimum', 'available', v_sum, 'minimum', v_min); END IF;
  IF v_dest = 'wallet' THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(p_customer::text, 4212));
    v_cap := public.rails_wallet_cap(p_customer);
    v_used := public.rails_wallet_committed(p_customer);
    IF v_cap IS NOT NULL AND v_used + v_sum > v_cap THEN RETURN jsonb_build_object('error', 'wallet_limit', 'room', greatest(v_cap - v_used, 0)); END IF;
  END IF;
  INSERT INTO rails_reward_redemptions (partner_id, customer_id, amount, destination, status, send, idempotency_key)
  VALUES (p_partner, p_customer, v_sum, v_dest, CASE WHEN v_dest = 'wallet' THEN 'successful' ELSE 'pending' END, CASE WHEN v_dest = 'wallet' THEN 'answered' ELSE 'queued' END, p_key)
  RETURNING * INTO v_row;
  UPDATE rails_reward_entries SET status = 'redeemed', redemption_id = v_row.id
    WHERE customer_id = p_customer AND status = 'earned' AND available_at <= now() AND redemption_id IS NULL;
  IF v_dest = 'wallet' THEN
    INSERT INTO rails_transactions (partner_id, customer_id, kind, provider, idempotency_key, currency, amount, fee, partner_share, platform_share, status, details)
    VALUES (p_partner, p_customer, 'wallet_receipt', 'rails', 'reward-' || v_row.id::text, 'ngn', v_sum, 0, 0, 0, 'successful',
            jsonb_build_object('funding', 'wallet', 'source', 'rewards', 'narration', 'Rewards', 'redemption_id', v_row.id));
  END IF;
  RETURN jsonb_build_object('redemption', to_jsonb(v_row), 'replayed', false);
END $function$;
