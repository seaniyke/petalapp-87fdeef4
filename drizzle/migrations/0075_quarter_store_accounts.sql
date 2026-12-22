CREATE TABLE public.quarter_store_accounts (
  partner_id uuid NOT NULL REFERENCES public.rails_partners(id),
  store text NOT NULL CHECK (store IN ('apple','google')),
  sealed text,
  label text NOT NULL DEFAULT '',
  app_found boolean NOT NULL DEFAULT false,
  signing_sealed text,
  connected_by uuid,
  checked_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (partner_id, store)
);
GRANT ALL ON public.quarter_store_accounts TO service_role;
ALTER TABLE public.quarter_store_accounts ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.quarter_app_builds ADD COLUMN platform text NOT NULL DEFAULT 'android' CHECK (platform IN ('android','ios'));

CREATE TABLE public.quarter_store_sends (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id uuid NOT NULL REFERENCES public.rails_partners(id),
  store text NOT NULL CHECK (store IN ('apple','google')),
  what text NOT NULL CHECK (what IN ('package','pictures')),
  build_id uuid REFERENCES public.quarter_app_builds(id),
  status text NOT NULL DEFAULT 'sending' CHECK (status IN ('sending','sent','failed')),
  version_code integer,
  failure text,
  sent_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);
CREATE INDEX quarter_store_sends_partner_idx ON public.quarter_store_sends (partner_id, created_at DESC);
CREATE INDEX quarter_store_sends_build_idx ON public.quarter_store_sends (build_id);
-- One package is sent to a store once: a second tap or a second person finds the first.
CREATE UNIQUE INDEX quarter_store_sends_one_per_build ON public.quarter_store_sends (build_id) WHERE what = 'package' AND status IN ('sending','sent');
-- One set of pictures at a time for a business.
CREATE UNIQUE INDEX quarter_store_sends_one_pictures ON public.quarter_store_sends (partner_id, store) WHERE what = 'pictures' AND status = 'sending';
GRANT ALL ON public.quarter_store_sends TO service_role;
ALTER TABLE public.quarter_store_sends ENABLE ROW LEVEL SECURITY;