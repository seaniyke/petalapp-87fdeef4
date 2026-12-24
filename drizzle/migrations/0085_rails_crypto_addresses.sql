CREATE TABLE public.rails_crypto_addresses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id uuid NOT NULL REFERENCES public.rails_partners(id),
  customer_id uuid NOT NULL REFERENCES public.rails_customers(id),
  coin text NOT NULL,
  network text NOT NULL,
  address text NOT NULL,
  address_id text,
  destination_tag text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (customer_id, coin, network)
);
CREATE INDEX rails_crypto_addresses_partner ON public.rails_crypto_addresses (partner_id);
GRANT ALL ON public.rails_crypto_addresses TO service_role;
ALTER TABLE public.rails_crypto_addresses ENABLE ROW LEVEL SECURITY;
CREATE POLICY "service role only" ON public.rails_crypto_addresses FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE INDEX rails_crypto_checkouts_customer ON public.rails_crypto_checkouts (customer_id);