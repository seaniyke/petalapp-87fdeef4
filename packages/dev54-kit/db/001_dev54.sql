-- INSTALL ONLY IN DEV54. No changes to Petal's database.
begin;
create table public.dev54_apps (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null,
  app_name text not null,
  bundle_id text not null unique,
  website_url text not null check (website_url like 'https://%'),
  verified_origin text,
  configuration jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
grant select on public.dev54_apps to authenticated;
grant all on public.dev54_apps to service_role;
alter table public.dev54_apps enable row level security;
create policy dev54_owner_read on public.dev54_apps for select to authenticated using (owner_id = auth.uid());

create table public.dev54_builds (
  id uuid primary key default gen_random_uuid(),
  app_id uuid not null references public.dev54_apps(id) on delete cascade,
  idempotency_key text not null,
  workflow text not null check (workflow in ('dev54-preview','dev54-android-store','dev54-testflight')),
  state text not null default 'queued' check (state in ('queued','running','compiled','uploading','processing','testers_available','failed','cancelled')),
  provider_job_id text unique,
  version_code bigint not null check (version_code > 0),
  configuration_snapshot jsonb not null,
  artifact_path text,
  artifact_sha256 text,
  artifact_expires_at timestamptz,
  measured_cost_usd numeric(14,6),
  cost_basis text not null default 'UNKNOWN' check (cost_basis in ('ACTUAL','ESTIMATED','UNKNOWN')),
  created_at timestamptz not null default now(),
  unique (app_id, idempotency_key),
  unique (app_id, workflow, version_code)
);
grant select on public.dev54_builds to authenticated;
grant all on public.dev54_builds to service_role;
alter table public.dev54_builds enable row level security;
create policy dev54_build_owner_read on public.dev54_builds for select to authenticated using (exists (select 1 from public.dev54_apps a where a.id = app_id and a.owner_id = auth.uid()));
create unique index dev54_one_active_build on public.dev54_builds(app_id) where state in ('queued','running','uploading');

create table public.dev54_credentials (
  app_id uuid not null references public.dev54_apps(id) on delete cascade,
  kind text not null check (kind in ('apple','google','android-upload-key')),
  ciphertext text not null check (ciphertext like 'v1.%'),
  key_version text not null,
  validated_at timestamptz,
  rotated_at timestamptz not null default now(),
  primary key (app_id, kind)
);
grant all on public.dev54_credentials to service_role;
revoke all on public.dev54_credentials from anon, authenticated;
alter table public.dev54_credentials enable row level security;
-- No client-readable credential policy. Verified server handlers only.

create table public.dev54_preview_entitlements (
  owner_id uuid primary key,
  claimed_by_build uuid references public.dev54_builds(id),
  consumed_at timestamptz
);
grant all on public.dev54_preview_entitlements to service_role;
revoke all on public.dev54_preview_entitlements from anon, authenticated;
alter table public.dev54_preview_entitlements enable row level security;
-- Entitlement claiming/releasing must be a transaction in the Dev54 backend.

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('dev54-assets','dev54-assets',false,10485760,array['image/png','image/jpeg']),
       ('dev54-artifacts','dev54-artifacts',false,536870912,array['application/vnd.android.package-archive','application/octet-stream'])
on conflict (id) do nothing;
-- Do not modify managed storage tables or add public object policies.
-- Verified server handlers issue short-lived upload/download links.
commit;