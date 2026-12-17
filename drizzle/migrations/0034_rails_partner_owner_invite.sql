ALTER TABLE public.rails_partners ADD COLUMN IF NOT EXISTS owner_email text;
ALTER TABLE public.rails_partners ADD CONSTRAINT rails_partners_owner_email_shape CHECK (owner_email IS NULL OR (owner_email = lower(owner_email) AND length(owner_email) BETWEEN 3 AND 200));
CREATE INDEX IF NOT EXISTS rails_partners_owner_email_idx ON public.rails_partners (owner_email) WHERE owner_email IS NOT NULL AND owner_user_id IS NULL;
COMMENT ON COLUMN public.rails_partners.owner_email IS 'Invited owner: the dashboard links to the person who signs in with this confirmed email. Cleared once linked.';