CREATE OR REPLACE FUNCTION public.rails_signup_reserve(p_partner uuid, p_email text, p_code_hash text, p_expires timestamptz, p_hour_cap integer, p_day_cap integer, p_partner_cap integer)
RETURNS uuid
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE made uuid;
BEGIN
  -- One business at a time, so two requests can never both see room under the same cap.
  PERFORM pg_advisory_xact_lock(hashtextextended('rails_signup:' || p_partner::text, 0));
  IF (SELECT count(*) FROM public.rails_signups WHERE partner_id = p_partner AND email = p_email AND created_at >= now() - interval '1 hour') >= p_hour_cap THEN RETURN NULL; END IF;
  IF (SELECT count(*) FROM public.rails_signups WHERE partner_id = p_partner AND email = p_email AND created_at >= now() - interval '1 day') >= p_day_cap THEN RETURN NULL; END IF;
  IF (SELECT count(*) FROM public.rails_signups WHERE partner_id = p_partner AND created_at >= now() - interval '1 hour') >= p_partner_cap THEN RETURN NULL; END IF;
  INSERT INTO public.rails_signups (partner_id, email, code_hash, expires_at) VALUES (p_partner, p_email, p_code_hash, p_expires) RETURNING id INTO made;
  RETURN made;
END;
$$;
REVOKE ALL ON FUNCTION public.rails_signup_reserve(uuid, text, text, timestamptz, integer, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rails_signup_reserve(uuid, text, text, timestamptz, integer, integer, integer) TO service_role;
CREATE INDEX IF NOT EXISTS rails_signups_partner_created_idx ON public.rails_signups (partner_id, created_at DESC);