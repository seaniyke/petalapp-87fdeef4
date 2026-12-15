ALTER TABLE public.rails_cards ADD COLUMN frozen_reason text;
COMMENT ON COLUMN public.rails_cards.frozen_reason IS 'Why an inactive card is frozen: zero_balance = frozen automatically, reactivated by the next load. NULL = frozen by the partner.';

CREATE TABLE public.rails_usd_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id uuid NOT NULL REFERENCES public.rails_partners(id),
  customer_id uuid NOT NULL REFERENCES public.rails_customers(id),
  provider text NOT NULL DEFAULT 'maplerad',
  provider_customer_id text,
  provider_reference text,
  provider_account_id text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','action_required','active','failed','frozen','dormant','closed')),
  kyc_link text,
  decline_reasons jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX rails_usd_accounts_customer_idx ON public.rails_usd_accounts (customer_id);
CREATE INDEX rails_usd_accounts_partner_idx ON public.rails_usd_accounts (partner_id);
CREATE UNIQUE INDEX rails_usd_accounts_reference_idx ON public.rails_usd_accounts (provider, provider_reference) WHERE provider_reference IS NOT NULL;
CREATE UNIQUE INDEX rails_usd_accounts_account_idx ON public.rails_usd_accounts (provider, provider_account_id) WHERE provider_account_id IS NOT NULL;
GRANT ALL ON public.rails_usd_accounts TO service_role;
ALTER TABLE public.rails_usd_accounts ENABLE ROW LEVEL SECURITY;

-- Dollars a customer holds: verified deposits less their fee, minus every other dollar movement that has not failed.
CREATE FUNCTION public.rails_usd_balance(p_customer uuid)
RETURNS numeric
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT COALESCE(SUM(CASE
    WHEN kind = 'usd_deposit' THEN CASE WHEN status = 'successful' THEN amount - fee ELSE 0 END
    WHEN status <> 'failed' THEN -(amount + fee)
    ELSE 0 END), 0)
  FROM public.rails_transactions
  WHERE customer_id = p_customer AND currency = 'usd';
$$;
REVOKE ALL ON FUNCTION public.rails_usd_balance(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rails_usd_balance(uuid) TO service_role;