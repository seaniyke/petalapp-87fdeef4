ALTER TABLE public.rails_partners
  ADD COLUMN IF NOT EXISTS exchange_fee_bps integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS site_slug text,
  ADD COLUMN IF NOT EXISTS site_host text,
  ADD COLUMN IF NOT EXISTS site_host_status text,
  ADD COLUMN IF NOT EXISTS assistant_enabled boolean NOT NULL DEFAULT false;
ALTER TABLE public.rails_partners ADD CONSTRAINT rails_partners_exchange_fee_bps_range CHECK (exchange_fee_bps >= 0 AND exchange_fee_bps <= 5000);
CREATE UNIQUE INDEX IF NOT EXISTS rails_partners_site_slug_key ON public.rails_partners (lower(site_slug)) WHERE site_slug IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS rails_partners_site_host_key ON public.rails_partners (lower(site_host)) WHERE site_host IS NOT NULL;

ALTER TABLE public.rails_sessions
  ADD COLUMN IF NOT EXISTS opened_by text NOT NULL DEFAULT 'partner',
  ADD COLUMN IF NOT EXISTS assistant_calls integer NOT NULL DEFAULT 0;

-- A customer's 4-digit PIN for moving money from a hosted page: only a keyed hash is kept.
CREATE TABLE public.rails_customer_pins (
  customer_id uuid PRIMARY KEY REFERENCES public.rails_customers(id) ON DELETE CASCADE,
  pin_hash text NOT NULL,
  salt text NOT NULL,
  failed_attempts integer NOT NULL DEFAULT 0,
  locked_until timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.rails_customer_pins TO service_role;
ALTER TABLE public.rails_customer_pins ENABLE ROW LEVEL SECURITY;

-- One-time codes emailed to a customer: to sign in on a business's own banking address, or to set a PIN.
CREATE TABLE public.rails_login_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id uuid NOT NULL REFERENCES public.rails_partners(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES public.rails_customers(id) ON DELETE CASCADE,
  purpose text NOT NULL CHECK (purpose IN ('sign_in', 'pin')),
  code_hash text NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX rails_login_codes_customer_idx ON public.rails_login_codes (customer_id, purpose, created_at DESC);
CREATE INDEX rails_login_codes_partner_idx ON public.rails_login_codes (partner_id);
GRANT ALL ON public.rails_login_codes TO service_role;
ALTER TABLE public.rails_login_codes ENABLE ROW LEVEL SECURITY;

-- Counts one wrong PIN and locks after five; one statement so two guesses sent together both count.
CREATE OR REPLACE FUNCTION public.rails_pin_failed(p_customer uuid, p_max integer, p_lock_minutes integer)
RETURNS TABLE(failed_attempts integer, locked_until timestamptz)
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE rails_customer_pins p
     SET failed_attempts = CASE WHEN p.failed_attempts + 1 >= p_max THEN 0 ELSE p.failed_attempts + 1 END,
         locked_until = CASE WHEN p.failed_attempts + 1 >= p_max THEN now() + make_interval(mins => p_lock_minutes) ELSE p.locked_until END,
         updated_at = now()
   WHERE p.customer_id = p_customer
  RETURNING p.failed_attempts, p.locked_until
$$;
REVOKE EXECUTE ON FUNCTION public.rails_pin_failed(uuid, integer, integer) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rails_pin_failed(uuid, integer, integer) TO service_role;

-- Uses up one attempt on a code and reports whether it may still be checked.
CREATE OR REPLACE FUNCTION public.rails_code_attempt(p_id uuid, p_max integer)
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  WITH u AS (
    UPDATE rails_login_codes c SET attempts = c.attempts + 1
     WHERE c.id = p_id AND c.used_at IS NULL AND c.expires_at > now() AND c.attempts < p_max
    RETURNING 1
  ) SELECT EXISTS (SELECT 1 FROM u)
$$;
REVOKE EXECUTE ON FUNCTION public.rails_code_attempt(uuid, integer) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rails_code_attempt(uuid, integer) TO service_role;

-- Counts one assistant question on a session, up to a cap.
CREATE OR REPLACE FUNCTION public.rails_assistant_use(p_session uuid, p_max integer)
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  WITH u AS (
    UPDATE rails_sessions s SET assistant_calls = s.assistant_calls + 1
     WHERE s.id = p_session AND s.assistant_calls < p_max AND s.expires_at > now()
    RETURNING 1
  ) SELECT EXISTS (SELECT 1 FROM u)
$$;
REVOKE EXECUTE ON FUNCTION public.rails_assistant_use(uuid, integer) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rails_assistant_use(uuid, integer) TO service_role;