ALTER TABLE public.rails_partners
  ADD COLUMN support_agent_id text,
  ADD COLUMN brand_color text CHECK (brand_color IS NULL OR brand_color ~ '^#[0-9a-fA-F]{6}$'),
  ADD COLUMN embed_origins text[] NOT NULL DEFAULT '{}';