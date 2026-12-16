DROP INDEX public.rails_verifications_one_open_per_customer;
CREATE UNIQUE INDEX rails_verifications_one_pending_per_customer ON public.rails_verifications (customer_id) WHERE status = 'pending';
CREATE INDEX rails_sessions_partner_idx ON public.rails_sessions (partner_id, created_at DESC);