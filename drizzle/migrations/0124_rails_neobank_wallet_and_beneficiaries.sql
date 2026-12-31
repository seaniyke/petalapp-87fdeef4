alter table public.rails_partners drop constraint if exists rails_partners_product_type_check;
alter table public.rails_partners add constraint rails_partners_product_type_check check (product_type in ('thrift', 'remittance', 'wallet'));

create table if not exists public.rails_beneficiaries (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null references public.rails_partners(id) on delete cascade,
  customer_id uuid not null references public.rails_customers(id) on delete cascade,
  bank_code text not null,
  bank_name text not null,
  account_number text not null,
  account_name text not null,
  last_sent_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (partner_id, customer_id, bank_code, account_number)
);
create index if not exists rails_beneficiaries_customer_recent_idx on public.rails_beneficiaries (partner_id, customer_id, last_sent_at desc);
grant all on public.rails_beneficiaries to service_role;
alter table public.rails_beneficiaries enable row level security;