CREATE TABLE public.mobile_subscription_jobs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 caller_tag text NOT NULL,
 target_key text NOT NULL,
 manifest jsonb NOT NULL,
 account_binding text NOT NULL,
 preview jsonb NOT NULL,
 status text NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','running','partial','completed')),
 results jsonb NOT NULL DEFAULT '[]'::jsonb,
 lease_until timestamptz,
 expires_at timestamptz NOT NULL DEFAULT now() + interval '24 hours',
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.mobile_subscription_jobs TO service_role;
REVOKE ALL ON public.mobile_subscription_jobs FROM anon, authenticated;
ALTER TABLE public.mobile_subscription_jobs ENABLE ROW LEVEL SECURITY;
CREATE POLICY mobile_subscription_jobs_service ON public.mobile_subscription_jobs FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE INDEX mobile_subscription_jobs_caller ON public.mobile_subscription_jobs(caller_tag, created_at DESC);
CREATE UNIQUE INDEX mobile_subscription_jobs_one_running_target ON public.mobile_subscription_jobs(target_key) WHERE status = 'running';
CREATE FUNCTION public.claim_mobile_subscription_job(p_id uuid, p_caller text) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE target text;
BEGIN
 SELECT target_key INTO target FROM public.mobile_subscription_jobs WHERE id=p_id AND caller_tag=p_caller AND expires_at > now();
 IF target IS NULL THEN RETURN false; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(target, 0));
 UPDATE public.mobile_subscription_jobs SET status='partial', lease_until=NULL, updated_at=now() WHERE target_key=target AND status='running' AND lease_until < now();
 IF EXISTS (SELECT 1 FROM public.mobile_subscription_jobs WHERE target_key=target AND status='running') THEN RETURN false; END IF;
 UPDATE public.mobile_subscription_jobs SET status='running', lease_until=now()+interval '5 minutes', updated_at=now() WHERE id=p_id AND caller_tag=p_caller AND status IN ('planned','partial') AND expires_at>now();
 RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION public.claim_mobile_subscription_job(uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_mobile_subscription_job(uuid,text) TO service_role;
COMMENT ON TABLE public.mobile_subscription_jobs IS 'Partner-scoped approved store subscription drafts and resumable execution; never store credentials.';