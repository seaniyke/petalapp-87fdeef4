ALTER TABLE public.rails_partners
  ADD COLUMN IF NOT EXISTS identity_workflow_id text,
  ADD COLUMN IF NOT EXISTS identity_address_workflow_id text;

COMMENT ON COLUMN public.rails_partners.identity_workflow_id IS 'Provider workflow for a Level 2 identity check; when set, overrides the platform default for this partner.';
COMMENT ON COLUMN public.rails_partners.identity_address_workflow_id IS 'Provider workflow for a Level 3 proof-of-address check; when set, overrides the platform default for this partner.';

UPDATE public.rails_partners
SET identity_workflow_id = 'e6726604-bdaf-4fb9-91a7-2e3879b1cd0c',
    identity_address_workflow_id = '2a3e9ba3-a39c-4b0b-b2f4-759b515444a6'
WHERE id = 'f3859de2-2097-425d-9f72-36c2f425c8b4';