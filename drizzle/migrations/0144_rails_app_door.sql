create table public.rails_app_practice (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null references public.rails_partners(id) on delete cascade,
  token_hash text not null unique,
  state jsonb not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index rails_app_practice_partner on public.rails_app_practice(partner_id, expires_at);
grant all on public.rails_app_practice to service_role;
alter table public.rails_app_practice enable row level security;
comment on table public.rails_app_practice is 'A practice customer of a testing business, for its built app: practice money only, no customer row, expires by itself. Service role only.';

create table public.rails_app_entries (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null references public.rails_partners(id) on delete cascade,
  session_id uuid references public.rails_sessions(id) on delete cascade,
  practice_id uuid references public.rails_app_practice(id) on delete cascade,
  code_hash text not null unique,
  challenge text not null,
  origin text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz,
  constraint rails_app_entries_one_owner check ((session_id is null) <> (practice_id is null))
);
create index rails_app_entries_expiry on public.rails_app_entries(expires_at);
grant all on public.rails_app_entries to service_role;
alter table public.rails_app_entries enable row level security;
comment on table public.rails_app_entries is 'A one-time code that hands a sign-in from Quarter''s sealed screen to a built app: hashed, one minute, bound to the app''s address and its own challenge. Service role only.';

create table public.rails_app_passes (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null references public.rails_partners(id) on delete cascade,
  session_id uuid references public.rails_sessions(id) on delete cascade,
  practice_id uuid references public.rails_app_practice(id) on delete cascade,
  token_hash text not null unique,
  origin text not null,
  hits integer not null default 0,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  constraint rails_app_passes_one_owner check ((session_id is null) <> (practice_id is null))
);
create index rails_app_passes_expiry on public.rails_app_passes(expires_at);
grant all on public.rails_app_passes to service_role;
alter table public.rails_app_passes enable row level security;
comment on table public.rails_app_passes is 'A built app''s view-only pass for one signed-in customer: hashed, short-lived, bound to the app''s address, read actions only. Service role only.';

create table public.rails_app_proposals (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null references public.rails_partners(id) on delete cascade,
  customer_id uuid references public.rails_customers(id) on delete cascade,
  practice_id uuid references public.rails_app_practice(id) on delete cascade,
  token_hash text not null unique,
  ask text not null,
  input jsonb not null default '{}'::jsonb,
  facts jsonb,
  origin text not null,
  return_url text not null,
  state text not null default 'pending' check (state in ('pending', 'working', 'done', 'refused', 'unclear', 'cancelled')),
  outcome jsonb,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  decided_at timestamptz,
  constraint rails_app_proposals_one_owner check ((customer_id is null) <> (practice_id is null))
);
create index rails_app_proposals_customer on public.rails_app_proposals(customer_id, state, expires_at);
create index rails_app_proposals_practice on public.rails_app_proposals(practice_id, state, expires_at);
grant all on public.rails_app_proposals to service_role;
alter table public.rails_app_proposals enable row level security;
comment on table public.rails_app_proposals is 'A change a built app proposed for one customer. Nothing happens until that customer approves it with their PIN on Quarter''s sealed screen; it is carried out at most once. Service role only.';

-- One step: count this read against the pass and return who it is for, only while it is live and under its allowance.
create or replace function public.rails_app_pass_hit(p_hash text, p_max integer)
returns table (id uuid, partner_id uuid, session_id uuid, practice_id uuid, origin text)
language sql
security definer
set search_path = public
as $$
  update public.rails_app_passes p
     set hits = p.hits + 1
   where p.token_hash = p_hash and p.expires_at > now() and p.hits < p_max
  returning p.id, p.partner_id, p.session_id, p.practice_id, p.origin;
$$;
revoke all on function public.rails_app_pass_hit(text, integer) from public, anon, authenticated;
grant execute on function public.rails_app_pass_hit(text, integer) to service_role;