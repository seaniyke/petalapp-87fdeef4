alter table public.quarter_owner_actions drop constraint if exists quarter_owner_actions_action_check;
alter table public.quarter_owner_actions add constraint quarter_owner_actions_action_check
  check (action in ('business_status', 'business_share', 'customer_hold', 'customer_release', 'price', 'application', 'agreement', 'signature', 'product_auto_repair', 'product_deliver', 'product_repair'));