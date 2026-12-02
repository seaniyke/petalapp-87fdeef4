ALTER TABLE public.mobile_subscription_jobs ADD COLUMN run_token uuid;
CREATE OR REPLACE FUNCTION public.claim_mobile_subscription_job(p_id uuid, p_caller text) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE target text;
BEGIN
 SELECT target_key INTO target FROM public.mobile_subscription_jobs WHERE id=p_id AND caller_tag=p_caller AND expires_at > now();
 IF target IS NULL THEN RETURN false; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(target, 0));
 UPDATE public.mobile_subscription_jobs SET status='partial', lease_until=NULL, run_token=NULL, updated_at=now() WHERE target_key=target AND status='running' AND lease_until < now();
 IF EXISTS (SELECT 1 FROM public.mobile_subscription_jobs WHERE target_key=target AND status='running') THEN RETURN false; END IF;
 UPDATE public.mobile_subscription_jobs SET status='running', run_token=gen_random_uuid(), lease_until=now()+interval '5 minutes', updated_at=now() WHERE id=p_id AND caller_tag=p_caller AND status IN ('planned','partial') AND expires_at>now();
 RETURN FOUND;
END;
$$;
CREATE FUNCTION public.claim_mobile_subscription_run(p_id uuid, p_caller text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE token uuid;
BEGIN
 IF NOT public.claim_mobile_subscription_job(p_id,p_caller) THEN RETURN NULL; END IF;
 SELECT run_token INTO token FROM public.mobile_subscription_jobs WHERE id=p_id AND caller_tag=p_caller;
 RETURN token;
END;
$$;
REVOKE ALL ON FUNCTION public.claim_mobile_subscription_run(uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_mobile_subscription_run(uuid,text) TO service_role;