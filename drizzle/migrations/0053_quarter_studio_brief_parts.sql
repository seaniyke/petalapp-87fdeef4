ALTER TABLE public.rails_partners
  ADD COLUMN IF NOT EXISTS brief text,
  ADD COLUMN IF NOT EXISTS parts text[],
  ADD COLUMN IF NOT EXISTS go_live_requested_at timestamptz;
ALTER TABLE public.rails_partners
  ADD CONSTRAINT rails_partners_brief_len CHECK (brief IS NULL OR char_length(brief) <= 600),
  ADD CONSTRAINT rails_partners_parts_known CHECK (parts IS NULL OR parts <@ ARRAY['cards','crypto','dollars']::text[]);