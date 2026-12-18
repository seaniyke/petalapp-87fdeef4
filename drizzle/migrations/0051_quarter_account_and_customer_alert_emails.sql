ALTER TABLE public.rails_partners ADD COLUMN IF NOT EXISTS customer_alerts_enabled boolean NOT NULL DEFAULT true;

ALTER TABLE public.quarter_email_messages DROP CONSTRAINT IF EXISTS quarter_email_messages_kind_check;
ALTER TABLE public.quarter_email_messages ADD CONSTRAINT quarter_email_messages_kind_check CHECK (kind = ANY (ARRAY['auth'::text, 'onboarding'::text, 'marketing'::text, 'billing'::text, 'account'::text]));

ALTER TABLE public.rails_email_log DROP CONSTRAINT IF EXISTS rails_email_log_kind_check;
ALTER TABLE public.rails_email_log ADD CONSTRAINT rails_email_log_kind_check CHECK (kind = ANY (ARRAY['sign_in'::text, 'pin'::text, 'sign_up'::text, 'money_in'::text, 'money_out'::text, 'bill'::text, 'card'::text, 'pin_changed'::text]));

CREATE INDEX IF NOT EXISTS rails_email_log_reference_idx ON public.rails_email_log (reference) WHERE reference IS NOT NULL;