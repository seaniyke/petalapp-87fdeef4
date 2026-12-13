ALTER TABLE public.rails_customers ADD COLUMN IF NOT EXISTS sudo_customer_id text;
CREATE TABLE public.rails_cards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id uuid NOT NULL REFERENCES public.rails_partners(id),
  customer_id uuid NOT NULL REFERENCES public.rails_customers(id),
  sudo_card_id text NOT NULL UNIQUE,
  idempotency_key text NOT NULL,
  currency text NOT NULL DEFAULT 'NGN',
  type text NOT NULL DEFAULT 'virtual',
  brand text,
  masked_pan text,
  expiry_month text,
  expiry_year text,
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (partner_id, idempotency_key)
);
ALTER TABLE public.rails_cards ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.rails_cards FROM anon, authenticated;
GRANT ALL ON public.rails_cards TO service_role;