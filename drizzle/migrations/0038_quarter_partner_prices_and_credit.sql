ALTER TABLE public.rails_partners ADD COLUMN markups jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.rails_usd_accounts ADD COLUMN opening_fee_charged_at timestamptz;
UPDATE public.rails_usd_accounts SET opening_fee_charged_at = now() WHERE opening_fee_charged_at IS NULL;

CREATE TABLE public.rails_partner_credits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id uuid NOT NULL REFERENCES public.rails_partners(id) ON DELETE CASCADE,
  amount_usd numeric(14,4) NOT NULL,
  kind text NOT NULL,
  ref text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (partner_id, ref)
);
CREATE INDEX rails_partner_credits_partner_created_idx ON public.rails_partner_credits (partner_id, created_at DESC);
GRANT ALL ON public.rails_partner_credits TO service_role;
ALTER TABLE public.rails_partner_credits ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.rails_partner_credit_balance(p_partner uuid)
RETURNS numeric
LANGUAGE sql
STABLE
SET search_path TO 'public'
AS $$
  SELECT COALESCE(SUM(amount_usd), 0) FROM public.rails_partner_credits WHERE partner_id = p_partner;
$$;
REVOKE EXECUTE ON FUNCTION public.rails_partner_credit_balance(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rails_partner_credit_balance(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.rails_grant_starting_credit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_amount numeric;
BEGIN
  SELECT CASE WHEN rule->>'flat' ~ '^[0-9]+(\.[0-9]+)?$' THEN (rule->>'flat')::numeric END INTO v_amount
  FROM public.rails_fee_defaults WHERE operation = 'starting_credit';
  v_amount := COALESCE(v_amount, 2);
  IF v_amount > 0 THEN
    INSERT INTO public.rails_partner_credits (partner_id, amount_usd, kind, ref)
    VALUES (NEW.id, v_amount, 'grant', 'starting-credit')
    ON CONFLICT (partner_id, ref) DO NOTHING;
  END IF;
  RETURN NEW;
END
$$;
REVOKE EXECUTE ON FUNCTION public.rails_grant_starting_credit() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER rails_partners_starting_credit
AFTER INSERT ON public.rails_partners
FOR EACH ROW EXECUTE FUNCTION public.rails_grant_starting_credit();

INSERT INTO public.rails_partner_credits (partner_id, amount_usd, kind, ref)
SELECT id, 2, 'grant', 'starting-credit' FROM public.rails_partners
ON CONFLICT (partner_id, ref) DO NOTHING;