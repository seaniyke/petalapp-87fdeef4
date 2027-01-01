create table public.rails_identity_vault (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid references public.rails_partners(id) on delete set null,
  customer_id uuid references public.rails_customers(id) on delete set null,
  verification_id uuid references public.rails_verifications(id) on delete set null,
  kind text not null check (kind in ('BVN','NIN','VNIN','BVN_USSD','ID_DOCUMENT')),
  identity_id text,
  number_sealed text not null,
  number_mac text not null,
  last4 text not null,
  details_sealed text,
  status text not null default 'unverified' check (status in ('unverified','verified')),
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index rails_identity_vault_check_uidx on public.rails_identity_vault (partner_id, identity_id) where identity_id is not null;
create unique index rails_identity_vault_verification_uidx on public.rails_identity_vault (verification_id) where verification_id is not null;
create index rails_identity_vault_customer_idx on public.rails_identity_vault (customer_id, created_at desc);
create index rails_identity_vault_partner_idx on public.rails_identity_vault (partner_id, created_at desc);
create index rails_identity_vault_mac_idx on public.rails_identity_vault (number_mac);

create table public.rails_identity_access_log (
  id uuid primary key default gen_random_uuid(),
  record_id uuid not null references public.rails_identity_vault(id),
  actor_user_id uuid not null,
  customer_id uuid,
  reason text not null check (length(btrim(reason)) between 4 and 200),
  created_at timestamptz not null default now()
);
create index rails_identity_access_log_record_idx on public.rails_identity_access_log (record_id, created_at desc);

create table public.rails_tier_rules (
  tier text primary key check (tier in ('verified_wallet')),
  rule jsonb not null,
  updated_at timestamptz not null default now()
);
insert into public.rails_tier_rules (tier, rule) values
  ('verified_wallet', '{"max_balance_ngn":"500000","daily_wallet_transfer_ngn":"200000","daily_own_bank_ngn":"500000","daily_crypto_send_usd":"500"}'::jsonb);

alter table public.rails_identity_vault enable row level security;
alter table public.rails_identity_access_log enable row level security;
alter table public.rails_tier_rules enable row level security;
revoke all on public.rails_identity_vault, public.rails_identity_access_log, public.rails_tier_rules from public, anon, authenticated;
grant select, insert, update on public.rails_identity_vault to service_role;
grant select, insert on public.rails_identity_access_log to service_role;
grant select, insert, update on public.rails_tier_rules to service_role;

-- A kept record is evidence: it is never removed, its number never changes, and a confirmation is never taken back.
create or replace function public.rails_identity_vault_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'identity records are never deleted';
  end if;
  if new.number_sealed is distinct from old.number_sealed or new.number_mac is distinct from old.number_mac
     or new.last4 is distinct from old.last4 or new.kind is distinct from old.kind or new.created_at is distinct from old.created_at then
    raise exception 'an identity record''s number cannot be changed';
  end if;
  if old.status = 'verified' and new.status <> 'verified' then
    raise exception 'a confirmed identity record stays confirmed';
  end if;
  if old.identity_id is not null and new.identity_id is distinct from old.identity_id then
    raise exception 'an identity record keeps its check';
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger rails_identity_vault_guard before update or delete on public.rails_identity_vault
  for each row execute function public.rails_identity_vault_guard();

create or replace function public.rails_identity_access_log_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  raise exception 'the record of who opened an identity number is never changed';
end $$;
create trigger rails_identity_access_log_guard before update or delete on public.rails_identity_access_log
  for each row execute function public.rails_identity_access_log_guard();
revoke all on function public.rails_identity_vault_guard() from public, anon, authenticated;
revoke all on function public.rails_identity_access_log_guard() from public, anon, authenticated;