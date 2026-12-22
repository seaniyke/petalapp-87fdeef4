ALTER TABLE public.quarter_app_builds ADD COLUMN version_code integer CHECK (version_code IS NULL OR version_code > 0);

-- Store packages made before this were all built as version 1.
UPDATE public.quarter_app_builds SET version_code = 1 WHERE kind = 'store' AND runner_id IS NOT NULL AND version_code IS NULL;

CREATE OR REPLACE FUNCTION public.quarter_reserve_app_build(p_partner uuid, p_kind text, p_bundle text, p_url text, p_marked boolean, p_by uuid, p_cap integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id uuid; v_busy uuid; v_count integer; v_key text; v_version integer;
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
  -- Google Play refuses an upload whose version is not above every earlier one. A number is used up even by a
  -- package that fails: the store only needs it to rise.
  IF p_kind = 'store' THEN
    SELECT coalesce(max(version_code), 0) + 1 INTO v_version FROM public.quarter_app_builds WHERE partner_id = p_partner AND kind = 'store';
  END IF;
  INSERT INTO public.quarter_app_builds (partner_id, kind, bundle_id, app_url, marked, started_by, version_code)
    VALUES (p_partner, p_kind, p_bundle, p_url, p_marked, p_by, v_version) RETURNING id INTO v_id;
  RETURN jsonb_build_object('status','reserved','id',v_id,'version',v_version);
END $$;
REVOKE ALL ON FUNCTION public.quarter_reserve_app_build(uuid, text, text, text, boolean, uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.quarter_reserve_app_build(uuid, text, text, text, boolean, uuid, integer) TO service_role;