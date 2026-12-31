alter table public.quarter_products add column if not exists live_project_id uuid;
alter table public.quarter_products add column if not exists live_url text;
alter table public.quarter_products add column if not exists price_fixed boolean not null default false;
comment on column public.quarter_products.live_project_id is 'While a product is built again: the earlier project whose website is still the one online.';
update public.quarter_products set live_project_id = 'e2c3b2b1-6180-4bda-879b-bfe09f30d9b1', live_url = 'https://100e8164.petal-e2c3b2b16180.pages.dev', price_fixed = true
  where partner_id = 'af76f881-076c-49be-b131-4cdb14cdcad0' and state <> 'ready' and live_project_id is null;
update public.quarter_products set live_project_id = '8f2523e5-dd67-4a50-8bbd-70ad1a0a1b65', live_url = 'https://petal-8f2523e5dd67.pages.dev', price_fixed = true
  where partner_id = '508e9365-9c6e-4a64-a8a4-a2c4b42b12e9' and state <> 'ready' and live_project_id is null;