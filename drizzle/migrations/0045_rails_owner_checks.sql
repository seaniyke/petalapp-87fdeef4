CREATE TABLE public.rails_owner_checks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id uuid NOT NULL REFERENCES public.rails_partners(id) ON DELETE CASCADE,
  provider_session_id text UNIQUE,
  provider_url text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','verified','declined','in_review','expired')),
  charge_status text NOT NULL DEFAULT 'none' CHECK (charge_status IN ('none','collected')),
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz
);
CREATE INDEX rails_owner_checks_partner_idx ON public.rails_owner_checks (partner_id, created_at DESC);
GRANT ALL ON public.rails_owner_checks TO service_role;
ALTER TABLE public.rails_owner_checks ENABLE ROW LEVEL SECURITY;