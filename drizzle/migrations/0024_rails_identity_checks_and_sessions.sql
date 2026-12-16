ALTER TABLE public.rails_customers
  ADD COLUMN kyc_status text NOT NULL DEFAULT 'unverified'
    CHECK (kyc_status IN ('unverified','pending','in_review','verified','declined','expired')),
  ADD COLUMN kyc_verified_at timestamptz;

CREATE TABLE public.rails_verifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id uuid NOT NULL REFERENCES public.rails_partners(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES public.rails_customers(id) ON DELETE CASCADE,
  provider text NOT NULL DEFAULT 'didit',
  provider_session_id text,
  provider_url text,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','in_review','verified','declined','expired')),
  reason text,
  result jsonb NOT NULL DEFAULT '{}'::jsonb,
  name_match boolean,
  document_hash text,
  charge numeric NOT NULL DEFAULT 0 CHECK (charge >= 0),
  charge_currency text NOT NULL DEFAULT 'usd',
  charge_status text NOT NULL DEFAULT 'none' CHECK (charge_status IN ('none','owed','collected','waived')),
  notified_status text,
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, provider_session_id)
);
CREATE INDEX rails_verifications_customer_idx ON public.rails_verifications (customer_id, created_at DESC);
CREATE INDEX rails_verifications_partner_idx ON public.rails_verifications (partner_id, created_at DESC);
-- One unfinished check per customer: a second start returns the first.
CREATE UNIQUE INDEX rails_verifications_one_open_per_customer ON public.rails_verifications (customer_id) WHERE status IN ('pending','in_review');
GRANT ALL ON public.rails_verifications TO service_role;
ALTER TABLE public.rails_verifications ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.rails_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id uuid NOT NULL REFERENCES public.rails_partners(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES public.rails_customers(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  capabilities text[] NOT NULL DEFAULT ARRAY['identity'],
  return_url text,
  expires_at timestamptz NOT NULL,
  last_seen_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX rails_sessions_customer_idx ON public.rails_sessions (customer_id, created_at DESC);
GRANT ALL ON public.rails_sessions TO service_role;
ALTER TABLE public.rails_sessions ENABLE ROW LEVEL SECURITY;