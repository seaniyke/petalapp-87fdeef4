CREATE TABLE public.rails_remit_sends (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id uuid NOT NULL REFERENCES public.rails_partners(id),
  customer_id uuid NOT NULL REFERENCES public.rails_customers(id),
  key text NOT NULL,
  coin text NOT NULL DEFAULT 'usdt',
  network text NOT NULL,
  address text NOT NULL,
  to_name text,
  amount numeric NOT NULL CHECK (amount > 0),
  naira numeric NOT NULL CHECK (naira > 0),
  rate numeric NOT NULL CHECK (rate > 0),
  state text NOT NULL DEFAULT 'buying' CHECK (state IN ('buying', 'sending', 'sent', 'kept', 'ended')),
  buy_tx_id uuid REFERENCES public.rails_transactions(id),
  send_tx_id uuid REFERENCES public.rails_transactions(id),
  sent_amount numeric,
  kept_reason text,
  checked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (partner_id, customer_id, key)
);
COMMENT ON TABLE public.rails_remit_sends IS 'One approved send abroad: naira buys USDT (buy_tx_id), which is then sent to the address (send_tx_id). Written only by the server.';
CREATE INDEX rails_remit_sends_partner_idx ON public.rails_remit_sends (partner_id, created_at DESC);
CREATE INDEX rails_remit_sends_customer_idx ON public.rails_remit_sends (partner_id, customer_id, created_at DESC);
CREATE INDEX rails_remit_sends_moving_idx ON public.rails_remit_sends (checked_at NULLS FIRST) WHERE state IN ('buying', 'sending');
ALTER TABLE public.rails_remit_sends ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.rails_remit_sends FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.rails_remit_sends TO service_role;

CREATE OR REPLACE FUNCTION public.rails_remit_summary(p_partner uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  WITH inn AS (
    SELECT k.id, k.received, k.status, k.expires_at, t.status AS sale_status, t.amount AS sale_naira,
           CASE WHEN t.id IS NOT NULL AND lower(t.currency) = 'ngn' THEN public.rails_tx_fee_earned(t) + public.rails_tx_commission_earned(t) ELSE 0 END AS earned
    FROM public.rails_crypto_checkouts k
    LEFT JOIN public.rails_transactions t ON t.id = k.sale_id
    WHERE k.partner_id = p_partner AND k.reference = 'remit'
  ), outt AS (
    SELECT s.id, s.state, s.naira, s.sent_amount,
           CASE WHEN b.id IS NOT NULL AND lower(b.currency) = 'ngn' THEN public.rails_tx_fee_earned(b) + public.rails_tx_commission_earned(b) ELSE 0 END AS earned
    FROM public.rails_remit_sends s
    LEFT JOIN public.rails_transactions b ON b.id = s.buy_tx_id
    WHERE s.partner_id = p_partner AND s.state <> 'ended'
  )
  SELECT jsonb_build_object(
    'in_total', (SELECT count(*) FROM inn),
    'in_waiting', (SELECT count(*) FROM inn WHERE coalesce(received, 0) <= 0 AND status = 'pending' AND expires_at > now()),
    'in_moving', (SELECT count(*) FROM inn WHERE coalesce(received, 0) > 0 AND sale_status IS DISTINCT FROM 'successful'),
    'in_paid', (SELECT count(*) FROM inn WHERE sale_status = 'successful'),
    'in_usd', (SELECT coalesce(sum(received), 0) FROM inn WHERE coalesce(received, 0) > 0),
    'in_naira', (SELECT coalesce(sum(sale_naira), 0) FROM inn WHERE sale_status = 'successful'),
    'out_total', (SELECT count(*) FROM outt),
    'out_moving', (SELECT count(*) FROM outt WHERE state IN ('buying', 'sending')),
    'out_sent', (SELECT count(*) FROM outt WHERE state = 'sent'),
    'out_usd', (SELECT coalesce(sum(sent_amount), 0) FROM outt WHERE state = 'sent'),
    'out_naira', (SELECT coalesce(sum(naira), 0) FROM outt),
    'earned', (SELECT coalesce(sum(earned), 0) FROM inn) + (SELECT coalesce(sum(earned), 0) FROM outt)
  );
$$;
REVOKE ALL ON FUNCTION public.rails_remit_summary(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rails_remit_summary(uuid) TO service_role;