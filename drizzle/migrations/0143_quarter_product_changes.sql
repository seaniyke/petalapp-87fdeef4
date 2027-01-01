create table public.quarter_product_changes (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null references public.rails_partners(id) on delete cascade,
  product_id uuid not null references public.quarter_products(id) on delete cascade,
  project_id uuid not null,
  words text not null check (char_length(words) between 8 and 600),
  brief text not null,
  state text not null default 'building' check (state in ('building', 'shipping', 'done', 'kept', 'undone')),
  turn_id uuid,
  build_id uuid,
  attempts integer not null default 0,
  asked_by uuid,
  from_build_id uuid not null,
  from_url text not null,
  before_files jsonb,
  work_before numeric not null default 0,
  to_url text,
  credits numeric,
  note text,
  findings jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  finished_at timestamptz
);
create unique index quarter_product_changes_one_working on public.quarter_product_changes(partner_id) where state in ('building', 'shipping');
create index quarter_product_changes_partner on public.quarter_product_changes(partner_id, created_at desc);
create index quarter_product_changes_product on public.quarter_product_changes(product_id);
create index quarter_product_changes_working on public.quarter_product_changes(updated_at) where state in ('building', 'shipping');
grant all on public.quarter_product_changes to service_role;
alter table public.quarter_product_changes enable row level security;
comment on table public.quarter_product_changes is 'One change a business asked for on its built website. It runs beside the live product: quarter_products keeps its address until the change passes review. Service role only.';