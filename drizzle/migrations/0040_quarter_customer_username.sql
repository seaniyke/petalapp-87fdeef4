ALTER TABLE public.rails_customers ADD COLUMN IF NOT EXISTS username text;
ALTER TABLE public.rails_customers ADD CONSTRAINT rails_customers_username_shape CHECK (username IS NULL OR username ~ '^[a-z][a-z0-9_]{2,19}$');
CREATE UNIQUE INDEX IF NOT EXISTS rails_customers_partner_username_idx ON public.rails_customers (partner_id, username) WHERE username IS NOT NULL;
ALTER TABLE public.rails_signups ADD COLUMN IF NOT EXISTS username text;