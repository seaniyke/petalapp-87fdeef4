CREATE TABLE public.rails_card_disputes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id uuid NOT NULL REFERENCES public.rails_partners(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL,
  card_id uuid NOT NULL REFERENCES public.rails_cards(id) ON DELETE CASCADE,
  sudo_transaction_id text NOT NULL,
  sudo_dispute_id text,
  reason text NOT NULL,
  explanation text NOT NULL,
  status text NOT NULL DEFAULT 'sending',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX rails_card_disputes_one_per_payment ON public.rails_card_disputes (sudo_transaction_id);
CREATE INDEX rails_card_disputes_card ON public.rails_card_disputes (card_id, created_at DESC);
CREATE INDEX rails_card_disputes_partner ON public.rails_card_disputes (partner_id);
ALTER TABLE public.rails_card_disputes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.rails_card_disputes FROM anon, authenticated;
GRANT ALL ON public.rails_card_disputes TO service_role;