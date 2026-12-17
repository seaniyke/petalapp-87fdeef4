ALTER TABLE public.rails_partners ADD COLUMN custard_workspace_id uuid;
CREATE UNIQUE INDEX rails_partners_custard_workspace_idx ON public.rails_partners (custard_workspace_id) WHERE custard_workspace_id IS NOT NULL;

CREATE TABLE public.quarter_custard_notices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dedupe_key text NOT NULL UNIQUE,
  event text NOT NULL,
  workspace_id uuid,
  partner_id uuid REFERENCES public.rails_partners(id) ON DELETE SET NULL,
  level text,
  balance_cents integer,
  threshold_cents integer,
  covered_cents integer,
  currency text,
  received_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX quarter_custard_notices_partner_idx ON public.quarter_custard_notices (partner_id, received_at DESC);
CREATE INDEX quarter_custard_notices_event_idx ON public.quarter_custard_notices (event, received_at DESC);
GRANT ALL ON public.quarter_custard_notices TO service_role;
ALTER TABLE public.quarter_custard_notices ENABLE ROW LEVEL SECURITY;