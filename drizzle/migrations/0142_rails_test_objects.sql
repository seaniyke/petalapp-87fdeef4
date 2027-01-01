create table public.rails_test_objects (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null references public.rails_partners(id) on delete cascade,
  customer_id uuid references public.rails_test_customers(id) on delete cascade,
  kind text not null check (kind in ('card', 'checkout', 'payment')),
  idempotency_key text not null check (char_length(idempotency_key) between 1 and 120),
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (partner_id, kind, idempotency_key)
);
create index rails_test_objects_partner on public.rails_test_objects(partner_id, kind, created_at desc);
create index rails_test_objects_customer on public.rails_test_objects(customer_id);
grant all on public.rails_test_objects to service_role;
alter table public.rails_test_objects enable row level security;
comment on table public.rails_test_objects is 'Test cards, crypto payment requests and payments a business in test mode makes through its key. Never a provider or money; never read once the business is live.';