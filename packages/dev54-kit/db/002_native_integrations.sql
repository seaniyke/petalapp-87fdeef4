-- Apply after 001_dev54.sql in DEV54 ONLY. Does not change Petal.
begin;
alter table public.dev54_credentials drop constraint if exists dev54_credentials_kind_check;
alter table public.dev54_credentials add constraint dev54_credentials_kind_check
  check (kind in ('apple','google','android-upload-key','apns','firebase','appsflyer'));
create table public.dev54_push_devices (
  id uuid primary key default gen_random_uuid(),
  app_id uuid not null references public.dev54_apps(id) on delete cascade,
  external_user_ref text not null,
  platform text not null check (platform in ('ios','android')),
  token_ciphertext text not null check (token_ciphertext like 'v1.%'),
  token_fingerprint text not null,
  consent_at timestamptz not null,
  revoked_at timestamptz,
  last_seen_at timestamptz not null default now(),
  unique (app_id, token_fingerprint)
);
grant all on public.dev54_push_devices to service_role;
revoke all on public.dev54_push_devices from anon, authenticated;
alter table public.dev54_push_devices enable row level security;
-- Only verified app-scoped server handlers may access encrypted, consented tokens.
commit;