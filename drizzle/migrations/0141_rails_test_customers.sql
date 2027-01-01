create table public.rails_test_customers (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null references public.rails_partners(id) on delete cascade,
  external_ref text not null check (char_length(external_ref) between 1 and 100),
  first_name text not null,
  last_name text not null,
  email text not null,
  phone text not null,
  country text not null default 'NG',
  created_at timestamptz not null default now(),
  unique (partner_id, external_ref)
);
create index rails_test_customers_partner on public.rails_test_customers(partner_id, created_at desc);
grant all on public.rails_test_customers to service_role;
alter table public.rails_test_customers enable row level security;
comment on table public.rails_test_customers is 'Customers a business in test mode creates through its key. Never a bank, a card, an identity check or money; never read once the business is live.';