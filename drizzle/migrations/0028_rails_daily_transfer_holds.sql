CREATE TABLE public.rails_transfer_holds (
  partner_id uuid NOT NULL REFERENCES public.rails_partners(id) ON DELETE CASCADE,
  idempotency_key text NOT NULL,
  customer_id uuid NOT NULL REFERENCES public.rails_customers(id) ON DELETE CASCADE,
  amount numeric NOT NULL CHECK (amount > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  released_at timestamptz,
  PRIMARY KEY (partner_id, idempotency_key)
);
CREATE INDEX rails_transfer_holds_customer_idx ON public.rails_transfer_holds (customer_id, created_at DESC);
GRANT ALL ON public.rails_transfer_holds TO service_role;
ALTER TABLE public.rails_transfer_holds ENABLE ROW LEVEL SECURITY;

-- Holds p_amount against the customer's daily transfer limit, one customer at a time.
-- Counts today's transfers that did not fail plus holds whose transfer is not in the ledger yet.
CREATE FUNCTION public.rails_reserve_daily_transfer(p_partner uuid, p_customer uuid, p_key text, p_amount numeric, p_cap numeric, p_since timestamptz)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_spent numeric;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(p_customer::text, 4211));
  IF EXISTS (SELECT 1 FROM rails_transfer_holds WHERE partner_id = p_partner AND idempotency_key = p_key AND customer_id = p_customer AND released_at IS NULL AND amount = p_amount) THEN
    RETURN jsonb_build_object('ok', true, 'spent', 0);
  END IF;
  SELECT COALESCE(SUM(a), 0) INTO v_spent FROM (
    SELECT t.amount::numeric AS a FROM rails_transactions t
      WHERE t.customer_id = p_customer AND t.kind = 'bank_transfer' AND t.status <> 'failed' AND t.created_at >= p_since
    UNION ALL
    SELECT h.amount FROM rails_transfer_holds h
      WHERE h.customer_id = p_customer AND h.released_at IS NULL AND h.created_at >= p_since
        AND NOT (h.partner_id = p_partner AND h.idempotency_key = p_key)
        AND NOT EXISTS (SELECT 1 FROM rails_transactions t WHERE t.partner_id = h.partner_id AND t.idempotency_key = h.idempotency_key)
  ) x;
  IF v_spent + p_amount > p_cap THEN
    RETURN jsonb_build_object('ok', false, 'spent', v_spent);
  END IF;
  INSERT INTO rails_transfer_holds (partner_id, idempotency_key, customer_id, amount)
    VALUES (p_partner, p_key, p_customer, p_amount)
    ON CONFLICT (partner_id, idempotency_key) DO UPDATE SET customer_id = EXCLUDED.customer_id, amount = EXCLUDED.amount, created_at = now(), released_at = NULL;
  RETURN jsonb_build_object('ok', true, 'spent', v_spent);
END $$;
REVOKE ALL ON FUNCTION public.rails_reserve_daily_transfer(uuid, uuid, text, numeric, numeric, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rails_reserve_daily_transfer(uuid, uuid, text, numeric, numeric, timestamptz) TO service_role;