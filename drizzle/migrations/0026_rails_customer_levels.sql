ALTER TABLE public.rails_customers
  ADD COLUMN kyc_level integer NOT NULL DEFAULT 0 CHECK (kyc_level BETWEEN 0 AND 3),
  ADD COLUMN occupation text,
  ADD COLUMN income_source text,
  ADD COLUMN profile_declared_at timestamptz;

UPDATE public.rails_customers SET kyc_level = 1
  WHERE account_type = 'individual' AND NOT pooled AND safehaven_account_number IS NOT NULL;

ALTER TABLE public.rails_verifications ADD COLUMN target_level integer NOT NULL DEFAULT 2 CHECK (target_level IN (2, 3));
ALTER TABLE public.rails_sessions ADD COLUMN target_level integer NOT NULL DEFAULT 2 CHECK (target_level IN (2, 3));

ALTER TABLE public.rails_partners
  ADD COLUMN level_enforcement text NOT NULL DEFAULT 'off' CHECK (level_enforcement IN ('off', 'new', 'all')),
  ADD COLUMN level_enforced_from timestamptz;

CREATE TABLE public.rails_level_rules (
  level integer PRIMARY KEY CHECK (level BETWEEN 0 AND 3),
  rule jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.rails_level_rules TO service_role;
ALTER TABLE public.rails_level_rules ENABLE ROW LEVEL SECURITY;

INSERT INTO public.rails_level_rules (level, rule) VALUES
  (0, '{"name":"Guest","products":[],"single_transfer_ngn":"0","daily_transfer_ngn":"0","max_balance_ngn":"0"}'),
  (1, '{"name":"Starter","products":["bank_account","bill_payments","bank_transfer"],"single_transfer_ngn":"50000","daily_transfer_ngn":"50000","max_balance_ngn":"300000"}'),
  (2, '{"name":"Verified","products":["bank_account","bill_payments","bank_transfer","ngn_card","crypto"],"single_transfer_ngn":"200000","daily_transfer_ngn":"500000","max_balance_ngn":"500000"}'),
  (3, '{"name":"Full","products":["bank_account","bill_payments","bank_transfer","ngn_card","crypto","usd_account","usd_card"],"single_transfer_ngn":"5000000","daily_transfer_ngn":"5000000","max_balance_ngn":null}');