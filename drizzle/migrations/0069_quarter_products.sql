create table public.quarter_products (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null unique references public.rails_partners(id) on delete cascade,
  project_id uuid not null,
  turn_id uuid,
  build_id uuid,
  state text not null default 'building' check (state in ('building','shipping','ready','failed')),
  url text,
  brief text not null,
  credits numeric,
  price_usd text,
  attempts integer not null default 1,
  note text,
  told_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.quarter_products is 'One built product per Quarter business: the Petal project behind it, where its build has reached, its address and its go-live price. Written only by the server.';
create index quarter_products_open on public.quarter_products (updated_at) where state in ('building','shipping');
alter table public.quarter_products enable row level security;
revoke all on public.quarter_products from public, anon, authenticated;
grant select, insert, update, delete on public.quarter_products to service_role;