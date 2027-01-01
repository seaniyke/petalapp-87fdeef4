create index if not exists rails_app_entries_partner on public.rails_app_entries(partner_id);
create index if not exists rails_app_entries_session on public.rails_app_entries(session_id);
create index if not exists rails_app_entries_practice on public.rails_app_entries(practice_id);
create index if not exists rails_app_passes_partner on public.rails_app_passes(partner_id);
create index if not exists rails_app_passes_session on public.rails_app_passes(session_id);
create index if not exists rails_app_passes_practice on public.rails_app_passes(practice_id);
create index if not exists rails_app_proposals_partner on public.rails_app_proposals(partner_id);