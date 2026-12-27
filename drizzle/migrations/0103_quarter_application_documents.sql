create table public.quarter_application_documents (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null references public.rails_partners(id) on delete cascade,
  kind text not null,
  path text not null,
  name text not null,
  mime text not null,
  size integer not null,
  uploaded_by uuid,
  created_at timestamptz not null default now(),
  unique (partner_id, kind)
);
comment on table public.quarter_application_documents is 'Company documents uploaded with a go-live application (one file per kind per business), kept in the private quarter-documents bucket. Written only by the server.';
grant select, insert, update, delete on public.quarter_application_documents to service_role;
alter table public.quarter_application_documents enable row level security;
revoke all on public.quarter_application_documents from public, anon, authenticated;