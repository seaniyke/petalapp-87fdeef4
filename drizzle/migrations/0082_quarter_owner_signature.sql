create table public.quarter_owner_signature (
  id boolean primary key default true check (id),
  signature jsonb not null,
  saved_by uuid not null,
  saved_at timestamptz not null default now()
);
comment on table public.quarter_owner_signature is 'The signature Quarter''s owner drew, placed on Quarter''s side of every agreement signed after it was saved. One row. Written only by quarter_save_owner_signature.';
grant select on public.quarter_owner_signature to service_role;
alter table public.quarter_owner_signature enable row level security;
revoke all on public.quarter_owner_signature from public, anon, authenticated;

alter table public.quarter_owner_actions drop constraint if exists quarter_owner_actions_action_check;
alter table public.quarter_owner_actions add constraint quarter_owner_actions_action_check
  check (action in ('business_status', 'business_share', 'customer_hold', 'customer_release', 'price', 'application', 'agreement', 'signature'));

-- Quarter's owner saves the signature that goes on Quarter's side of every agreement signed from then on.
-- An agreement already signed keeps the copy it was signed with, so this never changes a signed document.
create function public.quarter_save_owner_signature(p_actor uuid, p_signature jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_now timestamptz := now();
begin
  if p_actor is null or p_signature is null or coalesce(p_signature->>'kind', '') <> 'drawn'
     or jsonb_typeof(p_signature->'strokes') <> 'array' or jsonb_array_length(p_signature->'strokes') = 0
     or length(p_signature::text) > 200000 then
    return jsonb_build_object('status','invalid');
  end if;
  insert into public.quarter_owner_signature (id, signature, saved_by, saved_at)
    values (true, jsonb_build_object('kind', 'drawn', 'strokes', p_signature->'strokes'), p_actor, v_now)
    on conflict (id) do update set signature = excluded.signature, saved_by = excluded.saved_by, saved_at = excluded.saved_at;
  insert into public.quarter_owner_actions (actor_user_id, action, detail) values (p_actor, 'signature', '{}'::jsonb);
  return jsonb_build_object('status','saved','saved_at', v_now);
end;
$$;
revoke execute on function public.quarter_save_owner_signature(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.quarter_save_owner_signature(uuid, jsonb) to service_role;