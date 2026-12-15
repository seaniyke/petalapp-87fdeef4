ALTER TABLE public.rails_customers ADD COLUMN country text NOT NULL DEFAULT 'NG';
ALTER TABLE public.rails_customers ADD CONSTRAINT rails_customers_country_iso2 CHECK (country ~ '^[A-Z]{2}$');
COMMENT ON COLUMN public.rails_customers.country IS 'ISO-2 country the customer lives in; decides the identity number asked for and where dollars are paid out.';