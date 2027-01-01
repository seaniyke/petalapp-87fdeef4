-- Whether a customer's ID check is proved: document, liveness, face match and sanctions each passed by the provider,
-- or left for review on a check the owner approved by hand. Mirrors evidenceOf in rails/levels.ts.
CREATE OR REPLACE FUNCTION public.rails_identity_proved(p_customer uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.rails_verifications v
    WHERE v.customer_id = p_customer AND v.status = 'verified'
      AND (SELECT bool_and(
             v.result->'checks'->>k = 'passed'
             OR (v.reason = 'owner_approved' AND v.result->'checks'->>k = 'review'))
           FROM unnest(ARRAY['document','liveness','face_match','sanctions']) AS k) IS TRUE
  );
$$;

-- The most a customer's wallet may hold; NULL means no limit. A person with no bank account is a starter (their
-- level's figure, never above 100,000) unless their ID check is proved, when the verified wallet's own figure applies.
CREATE OR REPLACE FUNCTION public.rails_wallet_cap(p_customer uuid)
RETURNS numeric LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE c public.rails_customers; v_rule jsonb; v_cap numeric;
BEGIN
  SELECT * INTO c FROM public.rails_customers WHERE id = p_customer;
  IF NOT FOUND THEN RETURN 0; END IF;
  IF c.safehaven_account_number IS NOT NULL AND btrim(c.safehaven_account_number) <> '' THEN
    SELECT rule INTO v_rule FROM public.rails_level_rules WHERE level = c.kyc_level;
    RETURN COALESCE((v_rule->>'max_balance_ngn')::numeric, 100000);
  END IF;
  IF public.rails_identity_proved(p_customer) THEN
    SELECT rule INTO v_rule FROM public.rails_tier_rules WHERE tier = 'verified_wallet';
    -- A missing row is not "no limit": the starter figure stands until the owner's figures can be read.
    IF v_rule IS NOT NULL THEN RETURN (v_rule->>'max_balance_ngn')::numeric; END IF;
  END IF;
  SELECT rule INTO v_rule FROM public.rails_level_rules WHERE level = 0;
  v_cap := COALESCE((v_rule->>'max_balance_ngn')::numeric, 100000);
  RETURN LEAST(v_cap, 100000);
END $$;

REVOKE ALL ON FUNCTION public.rails_identity_proved(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rails_wallet_cap(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rails_identity_proved(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.rails_wallet_cap(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.rails_wallet_reservation_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE cap numeric; used numeric;
BEGIN
 IF TG_TABLE_NAME='rails_collections' THEN
  IF NOT NEW.wallet THEN RETURN NEW; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.customer_id::text,4212));
  IF NOT EXISTS(SELECT 1 FROM public.rails_customers c WHERE c.id=NEW.customer_id AND c.partner_id=NEW.partner_id AND NOT c.pooled) THEN RAISE EXCEPTION 'wallet_customer_not_found'; END IF;
  cap:=public.rails_wallet_cap(NEW.customer_id);
  used:=public.rails_wallet_committed(NEW.customer_id);
  IF NEW.amount<=NEW.fee OR NEW.fee<0 THEN RAISE EXCEPTION 'invalid_wallet_amount'; END IF;
  IF cap IS NOT NULL AND used+NEW.amount-NEW.fee>cap THEN RAISE EXCEPTION 'wallet_limit_exceeded'; END IF;
 ELSE
  IF NEW.details->>'funding' IS DISTINCT FROM 'wallet' THEN RETURN NEW; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.customer_id::text,4212));
  IF NEW.kind NOT IN ('virtual_account','wallet_receipt') AND NEW.status<>'failed' AND public.rails_wallet_balance(NEW.customer_id)<NEW.amount+NEW.fee THEN RAISE EXCEPTION 'insufficient_wallet_funds'; END IF;
 END IF;
 RETURN NEW;
END $function$;

-- The starter level opens bills only (owner, 1 Jan 2027); its limits stay as the owner set them.
UPDATE public.rails_level_rules SET rule = jsonb_set(rule, '{products}', '["bill_payments"]'::jsonb), updated_at = now() WHERE level = 0;