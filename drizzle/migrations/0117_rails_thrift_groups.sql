alter table public.rails_partners add column if not exists thrift boolean not null default false;

create table public.rails_thrift_groups (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null references public.rails_partners(id) on delete cascade,
  name text not null check (char_length(name) between 2 and 60),
  amount numeric(14,2) not null check (amount >= 100 and amount <= 5000000 and amount = trunc(amount)),
  frequency text not null check (frequency in ('daily','weekly','monthly')),
  slots int not null check (slots between 2 and 30),
  turn_order text not null default 'joined' check (turn_order in ('joined','random')),
  code text not null unique,
  status text not null default 'open' check (status in ('open','running','closed')),
  created_by uuid not null references public.rails_customers(id),
  starts_on date,
  created_at timestamptz not null default now(),
  started_at timestamptz
);
create index rails_thrift_groups_partner on public.rails_thrift_groups(partner_id, created_at desc);

create table public.rails_thrift_members (
  group_id uuid not null references public.rails_thrift_groups(id) on delete cascade,
  customer_id uuid not null references public.rails_customers(id),
  partner_id uuid not null references public.rails_partners(id) on delete cascade,
  position int,
  joined_at timestamptz not null default now(),
  primary key (group_id, customer_id),
  unique (group_id, position)
);
create index rails_thrift_members_customer on public.rails_thrift_members(customer_id);

create table public.rails_thrift_payments (
  group_id uuid not null references public.rails_thrift_groups(id) on delete cascade,
  round int not null,
  payer uuid not null references public.rails_customers(id),
  attempt int not null,
  partner_id uuid not null references public.rails_partners(id) on delete cascade,
  idempotency_key text not null,
  created_at timestamptz not null default now(),
  primary key (group_id, round, payer, attempt),
  unique (partner_id, idempotency_key)
);

create table public.rails_thrift_join_tries (
  customer_id uuid not null references public.rails_customers(id) on delete cascade,
  at timestamptz not null default now()
);
create index rails_thrift_join_tries_customer on public.rails_thrift_join_tries(customer_id, at desc);

alter table public.rails_thrift_groups enable row level security;
alter table public.rails_thrift_members enable row level security;
alter table public.rails_thrift_payments enable row level security;
alter table public.rails_thrift_join_tries enable row level security;
revoke all on public.rails_thrift_groups, public.rails_thrift_members, public.rails_thrift_payments, public.rails_thrift_join_tries from anon, authenticated;
grant all on public.rails_thrift_groups, public.rails_thrift_members, public.rails_thrift_payments, public.rails_thrift_join_tries to service_role;

-- When a round falls due: the first on the start day, each later one a day, a week or a month after the last.
create or replace function public.rails_thrift_due(p_start date, p_frequency text, p_round int)
returns date language sql immutable set search_path = public as $$
  select (p_start + case p_frequency when 'daily' then (p_round - 1) * interval '1 day' when 'weekly' then (p_round - 1) * interval '7 days' else (p_round - 1) * interval '1 month' end)::date
$$;

-- Whether this person may take part: this business's own customer, with a confirmed bank account, not on hold.
create or replace function public.rails_thrift_may(p_partner uuid, p_customer uuid)
returns text language sql stable security definer set search_path = public as $$
  select case
    when not exists (select 1 from rails_partners where id = p_partner and thrift) then 'thrift_off'
    when c.id is null or c.pooled then 'not_found'
    when c.held_at is not null then 'customer_on_hold'
    when coalesce(c.safehaven_account_number, '') = '' then 'verify_first'
    else null end
  from (select 1) one left join rails_customers c on c.id = p_customer and c.partner_id = p_partner
$$;

create or replace function public.rails_thrift_create(p_partner uuid, p_customer uuid, p_name text, p_amount numeric, p_frequency text, p_slots int, p_order text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_no text; v_id uuid; v_code text; v_try int := 0;
begin
  v_no := rails_thrift_may(p_partner, p_customer);
  if v_no is not null then return jsonb_build_object('ok', false, 'error', v_no); end if;
  perform pg_advisory_xact_lock(hashtextextended(p_customer::text, 7420));
  if (select count(*) from rails_thrift_members m join rails_thrift_groups g on g.id = m.group_id where m.customer_id = p_customer and g.status <> 'closed') >= 10 then
    return jsonb_build_object('ok', false, 'error', 'too_many_groups');
  end if;
  loop
    v_try := v_try + 1;
    select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + floor(random() * 32)::int, 1), '') into v_code from generate_series(1, 7);
    begin
      insert into rails_thrift_groups(partner_id, name, amount, frequency, slots, turn_order, code, created_by)
      values (p_partner, btrim(p_name), p_amount, p_frequency, p_slots, p_order, v_code, p_customer) returning id into v_id;
      exit;
    exception when unique_violation then
      if v_try >= 5 then return jsonb_build_object('ok', false, 'error', 'unavailable'); end if;
    end;
  end loop;
  insert into rails_thrift_members(group_id, customer_id, partner_id) values (v_id, p_customer, p_partner);
  return jsonb_build_object('ok', true, 'id', v_id);
exception when check_violation then
  return jsonb_build_object('ok', false, 'error', 'invalid');
end $$;

create or replace function public.rails_thrift_join(p_partner uuid, p_customer uuid, p_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_no text; g rails_thrift_groups;
begin
  v_no := rails_thrift_may(p_partner, p_customer);
  if v_no is not null then return jsonb_build_object('ok', false, 'error', v_no); end if;
  perform pg_advisory_xact_lock(hashtextextended(p_customer::text, 7420));
  if (select count(*) from rails_thrift_join_tries where customer_id = p_customer and at > now() - interval '1 hour') >= 5 then
    return jsonb_build_object('ok', false, 'error', 'too_many');
  end if;
  select * into g from rails_thrift_groups where code = upper(btrim(p_code)) and partner_id = p_partner for update;
  if not found or g.status <> 'open' then
    insert into rails_thrift_join_tries(customer_id) values (p_customer);
    return jsonb_build_object('ok', false, 'error', 'no_such_group');
  end if;
  if exists (select 1 from rails_thrift_members where group_id = g.id and customer_id = p_customer) then
    return jsonb_build_object('ok', true, 'id', g.id);
  end if;
  if (select count(*) from rails_thrift_members where group_id = g.id) >= g.slots then
    return jsonb_build_object('ok', false, 'error', 'group_full');
  end if;
  if (select count(*) from rails_thrift_members m join rails_thrift_groups x on x.id = m.group_id where m.customer_id = p_customer and x.status <> 'closed') >= 10 then
    return jsonb_build_object('ok', false, 'error', 'too_many_groups');
  end if;
  insert into rails_thrift_members(group_id, customer_id, partner_id) values (g.id, p_customer, p_partner);
  return jsonb_build_object('ok', true, 'id', g.id);
end $$;

-- Before a group starts: a member leaves, or the person who made it removes someone or closes it.
create or replace function public.rails_thrift_leave(p_partner uuid, p_customer uuid, p_group uuid, p_member uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare g rails_thrift_groups;
begin
  select * into g from rails_thrift_groups where id = p_group and partner_id = p_partner for update;
  if not found or not exists (select 1 from rails_thrift_members where group_id = p_group and customer_id = p_customer) then
    return jsonb_build_object('ok', false, 'error', 'no_such_group');
  end if;
  if g.status <> 'open' then return jsonb_build_object('ok', false, 'error', 'already_started'); end if;
  if p_member = g.created_by then
    if p_customer <> g.created_by then return jsonb_build_object('ok', false, 'error', 'not_allowed'); end if;
    update rails_thrift_groups set status = 'closed' where id = p_group;
    return jsonb_build_object('ok', true, 'closed', true);
  end if;
  if p_customer <> p_member and p_customer <> g.created_by then return jsonb_build_object('ok', false, 'error', 'not_allowed'); end if;
  delete from rails_thrift_members where group_id = p_group and customer_id = p_member;
  return jsonb_build_object('ok', true, 'closed', false);
end $$;

-- Starting fixes who is in, the order of turns and the day of the first round. It happens once.
create or replace function public.rails_thrift_start(p_partner uuid, p_customer uuid, p_group uuid, p_today date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare g rails_thrift_groups; v_n int; v_no text;
begin
  v_no := rails_thrift_may(p_partner, p_customer);
  if v_no is not null then return jsonb_build_object('ok', false, 'error', v_no); end if;
  select * into g from rails_thrift_groups where id = p_group and partner_id = p_partner for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'no_such_group'); end if;
  if g.created_by <> p_customer then return jsonb_build_object('ok', false, 'error', 'not_allowed'); end if;
  if g.status <> 'open' then return jsonb_build_object('ok', false, 'error', 'already_started'); end if;
  select count(*) into v_n from rails_thrift_members where group_id = p_group;
  if v_n < 2 then return jsonb_build_object('ok', false, 'error', 'needs_members'); end if;
  update rails_thrift_members m set position = o.n
  from (select customer_id, row_number() over (order by case when g.turn_order = 'random' then random() end, joined_at, customer_id) as n
        from rails_thrift_members where group_id = p_group) o
  where m.group_id = p_group and m.customer_id = o.customer_id;
  update rails_thrift_groups set status = 'running', slots = v_n, starts_on = p_today, started_at = now() where id = p_group;
  return jsonb_build_object('ok', true);
end $$;

-- One payment per member per round. Hands back the key to pay under, or says it is paid or still being processed.
-- A new try gets a new key only after every earlier try has plainly failed.
create or replace function public.rails_thrift_claim_payment(p_partner uuid, p_customer uuid, p_group uuid, p_round int, p_today date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare g rails_thrift_groups; v_to uuid; v_no text; v_last rails_thrift_payments; v_status text; v_n int; v_key text;
begin
  v_no := rails_thrift_may(p_partner, p_customer);
  if v_no is not null then return jsonb_build_object('result', v_no); end if;
  select * into g from rails_thrift_groups where id = p_group and partner_id = p_partner;
  if not found or g.status <> 'running' then return jsonb_build_object('result', 'not_running'); end if;
  -- One at a time for this member in this group.
  perform 1 from rails_thrift_members where group_id = p_group and customer_id = p_customer for update;
  if not found then return jsonb_build_object('result', 'not_running'); end if;
  if p_round is null or p_round < 1 or p_round > g.slots then return jsonb_build_object('result', 'no_such_round'); end if;
  if rails_thrift_due(g.starts_on, g.frequency, p_round) > p_today then return jsonb_build_object('result', 'not_due'); end if;
  select customer_id into v_to from rails_thrift_members where group_id = p_group and position = p_round;
  if v_to is null then return jsonb_build_object('result', 'no_such_round'); end if;
  if v_to = p_customer then return jsonb_build_object('result', 'own_turn'); end if;
  if exists (select 1 from rails_thrift_payments pay join rails_transactions t on t.partner_id = pay.partner_id and t.idempotency_key = pay.idempotency_key
             where pay.group_id = p_group and pay.round = p_round and pay.payer = p_customer and t.status = 'successful') then
    return jsonb_build_object('result', 'paid');
  end if;
  select * into v_last from rails_thrift_payments where group_id = p_group and round = p_round and payer = p_customer order by attempt desc limit 1;
  if found then
    select status into v_status from rails_transactions where partner_id = p_partner and idempotency_key = v_last.idempotency_key;
    if v_status is distinct from 'failed' then
      -- Either still being processed, or never reached the ledger: the same key is used, so it can never pay twice.
      return jsonb_build_object('result', case when v_status is null then 'pay' else 'pending' end, 'key', v_last.idempotency_key, 'to', v_to, 'amount', to_char(g.amount, 'FM999999999990.00'), 'name', g.name);
    end if;
    v_n := v_last.attempt + 1;
  else
    v_n := 1;
  end if;
  if v_n > 12 then return jsonb_build_object('result', 'too_many'); end if;
  v_key := 'thrift-' || replace(p_group::text, '-', '') || '-' || p_round || '-' || replace(p_customer::text, '-', '') || '-' || v_n;
  insert into rails_thrift_payments(group_id, round, payer, attempt, partner_id, idempotency_key) values (p_group, p_round, p_customer, v_n, p_partner, v_key);
  return jsonb_build_object('result', 'pay', 'key', v_key, 'to', v_to, 'amount', to_char(g.amount, 'FM999999999990.00'), 'name', g.name);
end $$;

-- A group as one of its members sees it. Nothing for anyone who is not in it.
create or replace function public.rails_thrift_view(p_partner uuid, p_group uuid, p_customer uuid, p_today date)
returns jsonb language sql stable security definer set search_path = public as $$
  with g as (select * from rails_thrift_groups where id = p_group and partner_id = p_partner),
  m as (
    select mem.customer_id, mem.position, mem.joined_at,
      btrim(coalesce(c.first_name, '') || ' ' || coalesce(nullif(left(btrim(coalesce(c.last_name, '')), 1), '') || '.', '')) as name
    from rails_thrift_members mem join rails_customers c on c.id = mem.customer_id where mem.group_id = p_group),
  paid as (
    select pay.round, pay.payer, bool_or(t.status = 'successful') as ok, bool_or(t.status = 'pending') as waiting
    from rails_thrift_payments pay
    left join rails_transactions t on t.partner_id = pay.partner_id and t.idempotency_key = pay.idempotency_key
    where pay.group_id = p_group group by pay.round, pay.payer),
  r as (
    select mm.position as round, mm.customer_id as recipient, mm.name, rails_thrift_due(g.starts_on, g.frequency, mm.position) as due
    from m mm cross join g where g.status = 'running' and mm.position is not null)
  select case when not exists (select 1 from m where customer_id = p_customer) then null else jsonb_build_object(
    'id', g.id, 'name', g.name, 'amount', to_char(g.amount, 'FM999999999990.00'), 'frequency', g.frequency, 'slots', g.slots, 'status', g.status,
    'order', g.turn_order, 'code', case when g.status = 'open' then g.code end, 'mine', g.created_by = p_customer, 'starts_on', g.starts_on,
    'members', (select coalesce(jsonb_agg(jsonb_build_object('id', m.customer_id, 'name', case when m.name = '' then 'Member' else m.name end, 'position', m.position, 'me', m.customer_id = p_customer, 'owner', m.customer_id = g.created_by) order by m.position nulls last, m.joined_at), '[]'::jsonb) from m),
    'rounds', (select coalesce(jsonb_agg(jsonb_build_object('round', r.round, 'due', r.due, 'to', case when r.name = '' then 'Member' else r.name end, 'yours', r.recipient = p_customer,
        'paid', (select count(*) from paid where paid.round = r.round and paid.ok),
        'state', case when r.recipient = p_customer then 'yours'
                      when exists (select 1 from paid where paid.round = r.round and paid.payer = p_customer and paid.ok) then 'paid'
                      when exists (select 1 from paid where paid.round = r.round and paid.payer = p_customer and paid.waiting) then 'processing'
                      when r.due <= p_today then 'due' else 'upcoming' end) order by r.round), '[]'::jsonb) from r)
  ) end from g
$$;

-- Every group this person is in that is not closed, newest first.
create or replace function public.rails_thrift_mine(p_partner uuid, p_customer uuid, p_today date)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(v order by created_at desc), '[]'::jsonb) from (
    select g.created_at, rails_thrift_view(p_partner, g.id, p_customer, p_today) as v
    from rails_thrift_members m join rails_thrift_groups g on g.id = m.group_id
    where m.customer_id = p_customer and g.partner_id = p_partner and g.status <> 'closed'
    order by g.created_at desc limit 10) x where v is not null
$$;

revoke all on function public.rails_thrift_due(date, text, int) from public, anon, authenticated;
revoke all on function public.rails_thrift_may(uuid, uuid) from public, anon, authenticated;
revoke all on function public.rails_thrift_create(uuid, uuid, text, numeric, text, int, text) from public, anon, authenticated;
revoke all on function public.rails_thrift_join(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.rails_thrift_leave(uuid, uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.rails_thrift_start(uuid, uuid, uuid, date) from public, anon, authenticated;
revoke all on function public.rails_thrift_claim_payment(uuid, uuid, uuid, int, date) from public, anon, authenticated;
revoke all on function public.rails_thrift_view(uuid, uuid, uuid, date) from public, anon, authenticated;
revoke all on function public.rails_thrift_mine(uuid, uuid, date) from public, anon, authenticated;
grant execute on function public.rails_thrift_due(date, text, int), public.rails_thrift_may(uuid, uuid), public.rails_thrift_create(uuid, uuid, text, numeric, text, int, text), public.rails_thrift_join(uuid, uuid, text), public.rails_thrift_leave(uuid, uuid, uuid, uuid), public.rails_thrift_start(uuid, uuid, uuid, date), public.rails_thrift_claim_payment(uuid, uuid, uuid, int, date), public.rails_thrift_view(uuid, uuid, uuid, date), public.rails_thrift_mine(uuid, uuid, date) to service_role;

update public.rails_partners set thrift = true where id = 'af76f881-076c-49be-b131-4cdb14cdcad0';