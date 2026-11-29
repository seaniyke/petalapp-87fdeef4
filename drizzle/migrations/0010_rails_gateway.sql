CREATE TABLE public.rails_partners (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  status text NOT NULL DEFAULT 'active',
  revenue_share_pct numeric(5,2) NOT NULL DEFAULT 0,
  fee_schedule jsonb NOT NULL DEFAULT '{}'::jsonb,
  webhook_url text,
  webhook_secret text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.rails_partners TO service_role;
ALTER TABLE public.rails_partners ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.rails_partner_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id uuid NOT NULL REFERENCES public.rails_partners(id) ON DELETE CASCADE,
  key_hash text NOT NULL UNIQUE,
  key_prefix text NOT NULL,
  mode text NOT NULL DEFAULT 'test',
  revoked_at timestamptz,
  last_used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.rails_partner_keys TO service_role;
ALTER TABLE public.rails_partner_keys ENABLE ROW LEVEL SECURITY;
CREATE INDEX rails_partner_keys_partner_idx ON public.rails_partner_keys(partner_id);

CREATE TABLE public.rails_customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id uuid NOT NULL REFERENCES public.rails_partners(id) ON DELETE CASCADE,
  external_ref text NOT NULL,
  first_name text NOT NULL,
  last_name text NOT NULL,
  email text NOT NULL,
  phone text NOT NULL,
  safehaven_account_id text,
  safehaven_account_number text,
  quidax_user_id text,
  status text NOT NULL DEFAULT 'pending',
  provider_errors jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (partner_id, external_ref)
);
GRANT ALL ON public.rails_customers TO service_role;
ALTER TABLE public.rails_customers ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.rails_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id uuid NOT NULL REFERENCES public.rails_partners(id) ON DELETE CASCADE,
  customer_id uuid REFERENCES public.rails_customers(id) ON DELETE SET NULL,
  kind text NOT NULL,
  provider text NOT NULL,
  provider_ref text,
  idempotency_key text,
  currency text NOT NULL,
  amount numeric(38,8) NOT NULL,
  fee numeric(38,8) NOT NULL DEFAULT 0,
  partner_share numeric(38,8) NOT NULL DEFAULT 0,
  platform_share numeric(38,8) NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'pending',
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (partner_id, idempotency_key)
);
GRANT ALL ON public.rails_transactions TO service_role;
ALTER TABLE public.rails_transactions ENABLE ROW LEVEL SECURITY;
CREATE INDEX rails_transactions_partner_created_idx ON public.rails_transactions(partner_id, created_at DESC);
CREATE INDEX rails_transactions_customer_idx ON public.rails_transactions(customer_id);
CREATE INDEX rails_transactions_provider_ref_idx ON public.rails_transactions(provider, provider_ref);

CREATE TABLE public.rails_webhook_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider text NOT NULL,
  event_id text NOT NULL,
  event_type text,
  payload jsonb NOT NULL,
  processed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, event_id)
);
GRANT ALL ON public.rails_webhook_events TO service_role;
ALTER TABLE public.rails_webhook_events ENABLE ROW LEVEL SECURITY;