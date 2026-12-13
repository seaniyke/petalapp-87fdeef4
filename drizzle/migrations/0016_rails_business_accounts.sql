ALTER TABLE public.rails_customers
  ADD COLUMN IF NOT EXISTS account_type text NOT NULL DEFAULT 'individual',
  ADD COLUMN IF NOT EXISTS company_name text,
  ADD COLUMN IF NOT EXISTS registration_number text;
ALTER TABLE public.rails_identity_sessions
  ADD COLUMN IF NOT EXISTS verified_at timestamptz;