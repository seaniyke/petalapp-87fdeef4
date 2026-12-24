CREATE TABLE public.rails_crypto_checkouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id uuid NOT NULL REFERENCES public.rails_partners(id),
  customer_id uuid NOT NULL REFERENCES public.rails_customers(id),
  coin text NOT NULL,
  network text NOT NULL,
  address text,
  address_id text,
  destination_tag text,
  amount numeric CHECK (amount IS NULL OR amount > 0),
  received numeric NOT NULL DEFAULT 0,
  reference text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  settle text NOT NULL DEFAULT 'hold' CHECK (settle IN ('hold','ngn')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid','underpaid','expired')),
  sale_id uuid,
  settle_note text,
  expires_at timestamptz NOT NULL,
  paid_at timestamptz,
  checked_at timestamptz NOT NULL DEFAULT now(),
  idempotency_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (partner_id, idempotency_key)
);
CREATE UNIQUE INDEX rails_crypto_checkouts_open_address ON public.rails_crypto_checkouts (lower(address)) WHERE address IS NOT NULL AND status = 'pending';
CREATE INDEX rails_crypto_checkouts_address ON public.rails_crypto_checkouts (lower(address));
CREATE INDEX rails_crypto_checkouts_partner ON public.rails_crypto_checkouts (partner_id, created_at DESC);
CREATE INDEX rails_crypto_checkouts_due ON public.rails_crypto_checkouts (checked_at) WHERE status = 'pending' OR (settle = 'ngn' AND sale_id IS NULL);
GRANT ALL ON public.rails_crypto_checkouts TO service_role;
ALTER TABLE public.rails_crypto_checkouts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "service role only" ON public.rails_crypto_checkouts FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE UNIQUE INDEX rails_transactions_crypto_deposit_once ON public.rails_transactions (provider, provider_ref) WHERE kind = 'crypto_deposit' AND provider_ref IS NOT NULL;

CREATE OR REPLACE FUNCTION public.rails_crypto_checkout_apply(p_checkout uuid)
RETURNS public.rails_crypto_checkouts LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE public.rails_crypto_checkouts k SET
    received = s.total,
    status = CASE WHEN s.total <= 0 THEN k.status WHEN k.amount IS NULL OR s.total >= k.amount THEN 'paid' ELSE 'underpaid' END,
    paid_at = CASE WHEN s.total > 0 THEN COALESCE(k.paid_at, now()) ELSE k.paid_at END,
    updated_at = now()
  FROM (SELECT COALESCE(SUM(amount), 0) AS total FROM public.rails_transactions
        WHERE kind = 'crypto_deposit' AND status = 'successful' AND details->>'checkout_id' = p_checkout::text) s
  WHERE k.id = p_checkout
  RETURNING k.*;
$$;
REVOKE ALL ON FUNCTION public.rails_crypto_checkout_apply(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rails_crypto_checkout_apply(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.rails_wallet_enqueue_event() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $function$
DECLARE crypto boolean := NEW.kind IN ('crypto_deposit','crypto_sell');
BEGIN
  IF NEW.status NOT IN ('successful','failed') THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN
    IF NOT crypto THEN RETURN NEW; END IF;
  ELSE
    IF NEW.status IS NOT DISTINCT FROM OLD.status THEN RETURN NEW; END IF;
    IF NOT (crypto OR NEW.kind IN ('wallet_transfer','wallet_receipt') OR (NEW.kind = 'bank_transfer' AND NEW.details->>'bank_reservation' = 'true')) THEN RETURN NEW; END IF;
  END IF;
  INSERT INTO public.rails_wallet_events(partner_id, transaction_id, status, payload)
  VALUES (NEW.partner_id, NEW.id, NEW.status, jsonb_build_object('type', 'transaction.' || NEW.status, 'data',
    jsonb_build_object('id', NEW.id, 'customer_id', NEW.customer_id, 'idempotency_key', NEW.idempotency_key, 'kind', NEW.kind,
      'amount', NEW.amount::text, 'currency', NEW.currency, 'fee', NEW.fee::text, 'status', NEW.status, 'provider_ref', NEW.provider_ref,
      'created_at', NEW.created_at, 'updated_at', NEW.updated_at,
      'reason', CASE WHEN NEW.status = 'failed' THEN 'Provider rejected the transaction.' ELSE NULL END,
      'transfer_id', COALESCE(NEW.details->>'transfer_id', NEW.id::text))
    || CASE WHEN crypto AND jsonb_typeof(NEW.details->'public') = 'object' THEN jsonb_build_object('crypto', NEW.details->'public') ELSE '{}'::jsonb END))
  ON CONFLICT (transaction_id, status) DO NOTHING;
  RETURN NEW;
END $function$;
DROP TRIGGER IF EXISTS rails_wallet_enqueue ON public.rails_transactions;
CREATE TRIGGER rails_wallet_enqueue AFTER INSERT OR UPDATE ON public.rails_transactions FOR EACH ROW EXECUTE FUNCTION public.rails_wallet_enqueue_event();