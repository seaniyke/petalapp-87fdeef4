alter table public.quarter_owner_actions drop constraint quarter_owner_actions_action_check;
alter table public.quarter_owner_actions add constraint quarter_owner_actions_action_check check (action = any (array[
  'business_status'::text, 'business_share'::text, 'customer_hold'::text, 'customer_release'::text, 'price'::text,
  'application'::text, 'agreement'::text, 'signature'::text,
  'product_auto_repair'::text, 'product_deliver'::text, 'product_repair'::text, 'product_rebuild'::text,
  'level_limits'::text, 'wallet_limits'::text, 'identity_search'::text, 'identity_opened'::text
]));