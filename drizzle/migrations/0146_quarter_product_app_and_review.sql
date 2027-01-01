ALTER TABLE public.quarter_products ADD COLUMN IF NOT EXISTS app boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN public.quarter_products.app IS 'True when this product was built with its own customer app under /app, served through the door (rails/app-door.server.ts).';
ALTER TABLE public.rails_app_practice ADD COLUMN IF NOT EXISTS review boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN public.rails_app_practice.review IS 'True for the practice customer Quarter''s finished-product check signs in as. Read only, practice money, any business status.';