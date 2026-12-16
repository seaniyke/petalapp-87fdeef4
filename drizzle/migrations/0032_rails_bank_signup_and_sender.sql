ALTER TABLE public.rails_partners
  ADD COLUMN IF NOT EXISTS signup_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS sender_name text,
  ADD COLUMN IF NOT EXISTS reply_to_email text;

CREATE TABLE public.rails_signups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id uuid NOT NULL REFERENCES public.rails_partners(id) ON DELETE CASCADE,
  email text NOT NULL,
  code_hash text NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  expires_at timestamptz NOT NULL,
  email_verified_at timestamptz,
  token_hash text,
  token_expires_at timestamptz,
  first_name text,
  last_name text,
  phone text,
  identity_type text,
  identity_id text,
  identity_checks integer NOT NULL DEFAULT 0,
  otp_attempts integer NOT NULL DEFAULT 0,
  customer_id uuid,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX rails_signups_partner_email_idx ON public.rails_signups (partner_id, email, created_at DESC);
CREATE UNIQUE INDEX rails_signups_token_idx ON public.rails_signups (token_hash) WHERE token_hash IS NOT NULL;
CREATE INDEX rails_signups_customer_idx ON public.rails_signups (customer_id) WHERE customer_id IS NOT NULL;

ALTER TABLE public.rails_signups ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.rails_signups FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.rails_signups TO service_role;

CREATE OR REPLACE FUNCTION public.rails_signup_bump(p_id uuid, p_field text, p_max integer)
RETURNS boolean
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE hit uuid;
BEGIN
  IF p_field = 'attempts' THEN
    UPDATE public.rails_signups SET attempts = attempts + 1 WHERE id = p_id AND attempts < p_max RETURNING id INTO hit;
  ELSIF p_field = 'identity_checks' THEN
    UPDATE public.rails_signups SET identity_checks = identity_checks + 1 WHERE id = p_id AND identity_checks < p_max RETURNING id INTO hit;
  ELSIF p_field = 'otp_attempts' THEN
    UPDATE public.rails_signups SET otp_attempts = otp_attempts + 1 WHERE id = p_id AND otp_attempts < p_max RETURNING id INTO hit;
  ELSE
    RETURN false;
  END IF;
  RETURN hit IS NOT NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.rails_signup_bump(uuid, text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rails_signup_bump(uuid, text, integer) TO service_role;