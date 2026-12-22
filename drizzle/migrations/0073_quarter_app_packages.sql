ALTER TABLE public.quarter_store_submissions ADD COLUMN bundle_id text CHECK (bundle_id IS NULL OR (length(bundle_id) <= 100 AND bundle_id ~ '^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$'));

CREATE TABLE public.quarter_app_keys (
  partner_id uuid PRIMARY KEY REFERENCES public.rails_partners(id),
  bundle_id text NOT NULL,
  sealed text NOT NULL,
  fingerprint text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.quarter_app_keys TO service_role;
ALTER TABLE public.quarter_app_keys ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.quarter_app_builds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id uuid NOT NULL REFERENCES public.rails_partners(id),
  kind text NOT NULL CHECK (kind IN ('test','store')),
  bundle_id text NOT NULL,
  app_url text NOT NULL,
  marked boolean NOT NULL,
  status text NOT NULL DEFAULT 'reserved' CHECK (status IN ('reserved','queued','running','succeeded','failed')),
  runner_id text,
  failure text,
  download_url text,
  download_expires_at timestamptz,
  started_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);
CREATE INDEX quarter_app_builds_partner_idx ON public.quarter_app_builds (partner_id, created_at DESC);
CREATE UNIQUE INDEX quarter_app_builds_one_in_flight ON public.quarter_app_builds (partner_id) WHERE status IN ('reserved','queued','running');
GRANT ALL ON public.quarter_app_builds TO service_role;
ALTER TABLE public.quarter_app_builds ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.quarter_reserve_app_build(p_partner uuid, p_kind text, p_bundle text, p_url text, p_marked boolean, p_by uuid, p_cap integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id uuid; v_busy uuid; v_count integer; v_key text;
BEGIN
  PERFORM 1 FROM public.rails_partners WHERE id = p_partner FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','not_found'); END IF;
  -- A request that never reached the builder, or one the builder never finished, stops holding the place.
  UPDATE public.quarter_app_builds SET status = 'failed', failure = 'not_started', finished_at = now(), updated_at = now()
    WHERE partner_id = p_partner AND status = 'reserved' AND created_at < now() - interval '5 minutes';
  UPDATE public.quarter_app_builds SET status = 'failed', failure = 'timed_out', finished_at = now(), updated_at = now()
    WHERE partner_id = p_partner AND status IN ('queued','running') AND created_at < now() - interval '3 hours';
  SELECT id INTO v_busy FROM public.quarter_app_builds WHERE partner_id = p_partner AND status IN ('reserved','queued','running') LIMIT 1;
  IF v_busy IS NOT NULL THEN RETURN jsonb_build_object('status','busy','id',v_busy); END IF;
  SELECT bundle_id INTO v_key FROM public.quarter_app_keys WHERE partner_id = p_partner;
  IF v_key IS NOT NULL AND v_key <> p_bundle THEN RETURN jsonb_build_object('status','bundle_locked'); END IF;
  SELECT count(*) INTO v_count FROM public.quarter_app_builds
    WHERE partner_id = p_partner AND kind = p_kind AND runner_id IS NOT NULL AND created_at > now() - interval '24 hours';
  IF v_count >= p_cap THEN RETURN jsonb_build_object('status','capped'); END IF;
  INSERT INTO public.quarter_app_builds (partner_id, kind, bundle_id, app_url, marked, started_by)
    VALUES (p_partner, p_kind, p_bundle, p_url, p_marked, p_by) RETURNING id INTO v_id;
  RETURN jsonb_build_object('status','reserved','id',v_id);
END $$;
REVOKE ALL ON FUNCTION public.quarter_reserve_app_build(uuid, text, text, text, boolean, uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.quarter_reserve_app_build(uuid, text, text, text, boolean, uuid, integer) TO service_role;