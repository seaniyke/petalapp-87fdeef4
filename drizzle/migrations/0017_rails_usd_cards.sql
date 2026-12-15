ALTER TABLE public.rails_cards
  ADD COLUMN provider text NOT NULL DEFAULT 'sudo',
  ADD COLUMN provider_card_id text,
  ADD COLUMN provider_reference text,
  ADD COLUMN card_name text;

UPDATE public.rails_cards SET provider_card_id = sudo_card_id WHERE provider_card_id IS NULL;

CREATE UNIQUE INDEX rails_cards_provider_card_idx ON public.rails_cards (provider, provider_card_id) WHERE provider_card_id IS NOT NULL;
CREATE UNIQUE INDEX rails_cards_provider_reference_idx ON public.rails_cards (provider, provider_reference) WHERE provider_reference IS NOT NULL;
CREATE INDEX rails_cards_customer_idx ON public.rails_cards (customer_id);

COMMENT ON COLUMN public.rails_cards.sudo_card_id IS 'DEPRECATED: replaced by provider + provider_card_id. Still written for Sudo cards; other providers store a unique placeholder.';

ALTER TABLE public.rails_partners ADD COLUMN card_details_access boolean NOT NULL DEFAULT false;

CREATE TABLE public.rails_partner_balances (
  partner_id uuid NOT NULL REFERENCES public.rails_partners(id),
  currency text NOT NULL,
  balance numeric NOT NULL DEFAULT 0 CHECK (balance >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (partner_id, currency)
);
GRANT ALL ON public.rails_partner_balances TO service_role;
ALTER TABLE public.rails_partner_balances ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.rails_card_access_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  card_id uuid NOT NULL REFERENCES public.rails_cards(id),
  partner_id uuid NOT NULL REFERENCES public.rails_partners(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX rails_card_access_log_card_idx ON public.rails_card_access_log (card_id, created_at DESC);
CREATE INDEX rails_card_access_log_partner_idx ON public.rails_card_access_log (partner_id);
GRANT ALL ON public.rails_card_access_log TO service_role;
ALTER TABLE public.rails_card_access_log ENABLE ROW LEVEL SECURITY;

-- Atomic balance change: a debit that would go below zero changes nothing and returns NULL.
CREATE FUNCTION public.rails_balance_move(p_partner uuid, p_currency text, p_delta numeric)
RETURNS numeric
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE v numeric;
BEGIN
  IF p_delta >= 0 THEN
    INSERT INTO public.rails_partner_balances (partner_id, currency, balance)
    VALUES (p_partner, lower(p_currency), p_delta)
    ON CONFLICT (partner_id, currency)
    DO UPDATE SET balance = public.rails_partner_balances.balance + EXCLUDED.balance, updated_at = now()
    RETURNING balance INTO v;
  ELSE
    UPDATE public.rails_partner_balances
    SET balance = balance + p_delta, updated_at = now()
    WHERE partner_id = p_partner AND currency = lower(p_currency) AND balance + p_delta >= 0
    RETURNING balance INTO v;
  END IF;
  RETURN v;
END $$;
REVOKE ALL ON FUNCTION public.rails_balance_move(uuid, text, numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rails_balance_move(uuid, text, numeric) TO service_role;