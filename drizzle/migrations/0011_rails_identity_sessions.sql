CREATE TABLE public.rails_identity_sessions (
 identity_id text PRIMARY KEY CHECK (length(identity_id) BETWEEN 1 AND 100),
 partner_id uuid NOT NULL REFERENCES public.rails_partners(id) ON DELETE CASCADE,
 identity_type text NOT NULL CHECK (identity_type IN ('BVN','NIN','VNIN','BVN_USSD')),
 number_hash text NOT NULL CHECK (length(number_hash) = 64),
 created_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.rails_identity_sessions TO service_role;
ALTER TABLE public.rails_identity_sessions ENABLE ROW LEVEL SECURITY;
CREATE POLICY rails_identity_gateway_only ON public.rails_identity_sessions FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE INDEX rails_identity_sessions_partner_idx ON public.rails_identity_sessions(partner_id);
COMMENT ON TABLE public.rails_identity_sessions IS 'Partner-scoped identity references only; never store OTPs, raw identity numbers or verified personal records here.';