ALTER TABLE public.rails_partners
  ADD COLUMN IF NOT EXISTS marketing_opt_in boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS marketing_email text,
  ADD COLUMN IF NOT EXISTS marketing_opted_at timestamptz;

CREATE TABLE public.quarter_email_campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_by uuid NOT NULL,
  subject text NOT NULL,
  body_text text NOT NULL,
  link_url text,
  link_label text,
  status text NOT NULL DEFAULT 'sending' CHECK (status IN ('sending', 'completed', 'failed')),
  recipient_count integer NOT NULL DEFAULT 0,
  accepted_count integer NOT NULL DEFAULT 0,
  failed_count integer NOT NULL DEFAULT 0,
  suppressed_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);
GRANT ALL ON public.quarter_email_campaigns TO service_role;
ALTER TABLE public.quarter_email_campaigns ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.quarter_email_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id uuid REFERENCES public.quarter_email_campaigns(id) ON DELETE SET NULL,
  partner_id uuid REFERENCES public.rails_partners(id) ON DELETE SET NULL,
  recipient text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('auth', 'onboarding', 'marketing')),
  reference text NOT NULL UNIQUE,
  provider_id text,
  status text NOT NULL CHECK (status IN ('accepted', 'delivered', 'bounced', 'complained', 'failed', 'suppressed')),
  error_message text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX quarter_email_messages_campaign_idx ON public.quarter_email_messages(campaign_id);
CREATE INDEX quarter_email_messages_partner_idx ON public.quarter_email_messages(partner_id);
CREATE INDEX quarter_email_messages_recipient_idx ON public.quarter_email_messages(recipient, created_at DESC);
CREATE UNIQUE INDEX quarter_email_messages_provider_idx ON public.quarter_email_messages(provider_id) WHERE provider_id IS NOT NULL;
GRANT ALL ON public.quarter_email_messages TO service_role;
ALTER TABLE public.quarter_email_messages ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.quarter_email_suppressions (
  email text PRIMARY KEY,
  reason text NOT NULL CHECK (reason IN ('unsubscribe', 'bounce', 'complaint')),
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.quarter_email_suppressions TO service_role;
ALTER TABLE public.quarter_email_suppressions ENABLE ROW LEVEL SECURITY;

CREATE INDEX rails_partners_marketing_email_idx ON public.rails_partners(marketing_email) WHERE marketing_opt_in;
