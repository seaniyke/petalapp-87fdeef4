CREATE TABLE public.rails_credit_topups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id uuid NOT NULL REFERENCES public.rails_partners(id) ON DELETE CASCADE,
  idempotency_key text NOT NULL,
  amount_usd numeric NOT NULL CHECK (amount_usd > 0),
  amount_ngn numeric NOT NULL CHECK (amount_ngn > 0),
  rate numeric NOT NULL CHECK (rate > 0),
  status text NOT NULL DEFAULT 'provisioning' CHECK (status IN ('provisioning','pending','paid','review','unknown','failed')),
  provider_account_id text UNIQUE,
  account_number text,
  account_name text,
  expires_at timestamptz,
  session_id text UNIQUE,
  paid_amount numeric,
  paid_at timestamptz,
  review_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (partner_id, idempotency_key)
);
CREATE INDEX rails_credit_topups_partner_idx ON public.rails_credit_topups (partner_id, created_at DESC);
CREATE INDEX rails_credit_topups_open_idx ON public.rails_credit_topups (created_at) WHERE status = 'pending';
GRANT ALL ON public.rails_credit_topups TO service_role;
ALTER TABLE public.rails_credit_topups ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.confirm_rails_credit_topup(p_topup uuid, p_session text, p_amount numeric, p_paid_at timestamptz)
RETURNS public.rails_credit_topups
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE t public.rails_credit_topups;
BEGIN
  SELECT * INTO t FROM public.rails_credit_topups WHERE id = p_topup FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'topup_not_found'; END IF;
  -- Already settled: the same payment again changes nothing; a different one is noted for the owner, never credited.
  IF t.status IN ('paid', 'review') THEN
    IF t.session_id IS DISTINCT FROM p_session AND t.review_reason IS NULL THEN
      UPDATE public.rails_credit_topups SET review_reason = 'additional_payment', updated_at = now() WHERE id = t.id RETURNING * INTO t;
    END IF;
    RETURN t;
  END IF;
  IF p_amount IS NULL OR p_amount <> t.amount_ngn THEN
    UPDATE public.rails_credit_topups SET status = 'review', review_reason = 'amount_mismatch', session_id = p_session, paid_amount = p_amount, paid_at = p_paid_at, updated_at = now()
      WHERE id = t.id RETURNING * INTO t;
    RETURN t;
  END IF;
  UPDATE public.rails_credit_topups SET status = 'paid', session_id = p_session, paid_amount = p_amount, paid_at = p_paid_at, updated_at = now()
    WHERE id = t.id RETURNING * INTO t;
  INSERT INTO public.rails_partner_credits (partner_id, amount_usd, kind, ref, details)
    VALUES (t.partner_id, t.amount_usd, 'topup', 'topup-' || t.id::text, jsonb_build_object('ngn', t.amount_ngn, 'rate', t.rate, 'session', p_session))
    ON CONFLICT (partner_id, ref) DO NOTHING;
  RETURN t;
END;
$function$;
REVOKE ALL ON FUNCTION public.confirm_rails_credit_topup(uuid, text, numeric, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_rails_credit_topup(uuid, text, numeric, timestamptz) TO service_role;