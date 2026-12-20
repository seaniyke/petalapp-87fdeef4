ALTER TABLE public.quarter_email_messages ADD COLUMN IF NOT EXISTS asked_by text;
CREATE INDEX IF NOT EXISTS quarter_email_messages_auth_recent_idx ON public.quarter_email_messages (created_at DESC) WHERE kind = 'auth';

CREATE OR REPLACE FUNCTION public.quarter_auth_mail_reserve(p_email text, p_asked_by text, p_reference text, p_per_address integer, p_per_visitor integer, p_all integer)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_since timestamptz := now() - interval '1 hour';
  v_email text := lower(btrim(p_email));
BEGIN
  -- One at a time: requests arriving together are counted after each other.
  PERFORM pg_advisory_xact_lock(hashtext('quarter-auth-mail'));
  IF (SELECT count(*) FROM public.quarter_email_messages WHERE kind = 'auth' AND created_at >= v_since AND recipient = v_email) >= p_per_address THEN RETURN false; END IF;
  IF p_asked_by IS NOT NULL AND (SELECT count(*) FROM public.quarter_email_messages WHERE kind = 'auth' AND created_at >= v_since AND asked_by = p_asked_by) >= p_per_visitor THEN RETURN false; END IF;
  IF (SELECT count(*) FROM public.quarter_email_messages WHERE kind = 'auth' AND created_at >= v_since) >= p_all THEN RETURN false; END IF;
  -- Held as not sent until the sender answers; a send that fails still uses its place.
  INSERT INTO public.quarter_email_messages (recipient, kind, reference, status, error_message, asked_by)
  VALUES (v_email, 'auth', p_reference, 'failed', 'reserved', p_asked_by);
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.quarter_auth_mail_reserve(text, text, text, integer, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.quarter_auth_mail_reserve(text, text, text, integer, integer, integer) TO service_role;