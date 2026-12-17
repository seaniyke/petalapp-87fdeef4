CREATE TABLE public.rails_email_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id uuid NOT NULL REFERENCES public.rails_partners(id) ON DELETE CASCADE,
  recipient text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('sign_in', 'pin', 'sign_up')),
  sender text NOT NULL CHECK (sender IN ('own', 'quarter')),
  accepted boolean NOT NULL,
  provider_id text,
  reference text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX rails_email_log_partner_idx ON public.rails_email_log (partner_id, created_at DESC);
CREATE INDEX rails_email_log_recipient_idx ON public.rails_email_log (partner_id, recipient, created_at DESC);
GRANT ALL ON public.rails_email_log TO service_role;
ALTER TABLE public.rails_email_log ENABLE ROW LEVEL SECURITY;