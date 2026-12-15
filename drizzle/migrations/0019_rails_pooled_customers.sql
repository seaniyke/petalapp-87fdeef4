ALTER TABLE public.rails_customers ADD COLUMN pooled boolean NOT NULL DEFAULT false;

CREATE UNIQUE INDEX rails_customers_one_pooled_per_partner ON public.rails_customers (partner_id) WHERE pooled;
CREATE INDEX IF NOT EXISTS rails_transactions_customer_id_idx ON public.rails_transactions (customer_id);

-- Naira a pooled customer may still spend: verified collection payments minus every charge that has not failed.
CREATE FUNCTION public.rails_pooled_balance(p_customer uuid)
RETURNS numeric
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT COALESCE(SUM(CASE
    WHEN kind = 'virtual_account' AND details->>'source' = 'verified_collection' AND status = 'successful' THEN amount
    WHEN kind <> 'virtual_account' AND status <> 'failed' THEN -(amount + fee)
    ELSE 0 END), 0)
  FROM public.rails_transactions
  WHERE customer_id = p_customer AND currency = 'ngn';
$$;

REVOKE ALL ON FUNCTION public.rails_pooled_balance(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rails_pooled_balance(uuid) TO service_role;