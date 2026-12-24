ALTER TABLE public.rails_partners ADD COLUMN auto_convert boolean NOT NULL DEFAULT false;
ALTER TABLE public.rails_customers
  ADD COLUMN auto_convert boolean,
  ADD COLUMN payout_bank_code text CHECK (payout_bank_code IS NULL OR payout_bank_code ~ '^[0-9]{3,6}$'),
  ADD COLUMN payout_account_number text CHECK (payout_account_number IS NULL OR payout_account_number ~ '^[0-9]{10}$'),
  ADD COLUMN payout_account_name text,
  ADD COLUMN payout_bank_name text;
COMMENT ON COLUMN public.rails_customers.auto_convert IS 'The customer''s own choice for turning arriving crypto into naira; null follows rails_partners.auto_convert.';

CREATE TABLE public.rails_treasury_moves (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('swap','topup')),
  sale_id uuid REFERENCES public.rails_transactions(id),
  coin text,
  coins numeric,
  naira numeric NOT NULL DEFAULT 0,
  fee numeric NOT NULL DEFAULT 0,
  reference text NOT NULL UNIQUE,
  quotation_id text,
  provider_id text,
  state text NOT NULL DEFAULT 'claimed' CHECK (state IN ('claimed','sent','done','failed','unclear')),
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (kind <> 'swap' OR (sale_id IS NOT NULL AND coin IS NOT NULL AND coins > 0))
);
GRANT ALL ON public.rails_treasury_moves TO service_role;
ALTER TABLE public.rails_treasury_moves ENABLE ROW LEVEL SECURITY;
-- One swap per sale unless the earlier one is known to have failed; one top-up in flight at a time.
CREATE UNIQUE INDEX rails_treasury_one_swap_per_sale ON public.rails_treasury_moves (sale_id) WHERE kind = 'swap' AND state <> 'failed';
CREATE UNIQUE INDEX rails_treasury_one_topup_in_flight ON public.rails_treasury_moves (kind) WHERE kind = 'topup' AND state IN ('claimed','sent');
CREATE INDEX rails_treasury_moves_open_idx ON public.rails_treasury_moves (state, updated_at) WHERE state IN ('claimed','sent','unclear');
CREATE INDEX rails_treasury_moves_sale_idx ON public.rails_treasury_moves (sale_id);
CREATE INDEX rails_treasury_moves_created_idx ON public.rails_treasury_moves (created_at DESC);
-- Deposits still waiting to be turned into naira are found without reading every deposit.
CREATE INDEX rails_transactions_auto_convert_due_idx ON public.rails_transactions ((details->'auto'->>'state')) WHERE kind = 'crypto_deposit';