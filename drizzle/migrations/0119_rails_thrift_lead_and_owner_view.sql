alter table public.rails_partners add column if not exists product_type text check (product_type in ('thrift'));
comment on column public.rails_partners.product_type is 'What the business''s own product is built around; decides which screen its customers'' app opens on. Null = the general app.';
update public.rails_partners set product_type = 'thrift' where thrift and product_type is null;

-- A business's own thrift groups, most overdue first, a page at a time. A payment is overdue once its round's day has passed.
create or replace function public.rails_thrift_partner_groups(p_partner uuid, p_today date, p_offset int, p_limit int)
returns jsonb language sql stable security definer set search_path = public as $$
  with g as (select * from rails_thrift_groups where partner_id = p_partner and status <> 'closed'),
  ok as (
    select distinct pay.group_id, pay.round, pay.payer
    from rails_thrift_payments pay
    join rails_transactions t on t.partner_id = pay.partner_id and t.idempotency_key = pay.idempotency_key
    where pay.partner_id = p_partner and t.status = 'successful'),
  owed as (
    select g.id as group_id, count(*)::int as missed
    from g join rails_thrift_members r on r.group_id = g.id and r.position is not null
    join rails_thrift_members p on p.group_id = g.id and p.customer_id <> r.customer_id
    where g.status = 'running' and rails_thrift_due(g.starts_on, g.frequency, r.position) < p_today
      and not exists (select 1 from ok where ok.group_id = g.id and ok.round = r.position and ok.payer = p.customer_id)
    group by g.id),
  rows as (
    select g.id, g.name, g.amount, g.frequency, g.slots, g.status, g.starts_on, g.created_at,
      (select count(*)::int from rails_thrift_members m where m.group_id = g.id) as members,
      coalesce(owed.missed, 0) as missed,
      case when g.status = 'running' then (select count(*)::int from rails_thrift_members r where r.group_id = g.id and r.position is not null and rails_thrift_due(g.starts_on, g.frequency, r.position) <= p_today) end as round_now,
      case when g.status = 'running' then (select min(rails_thrift_due(g.starts_on, g.frequency, r.position)) from rails_thrift_members r where r.group_id = g.id and r.position is not null and rails_thrift_due(g.starts_on, g.frequency, r.position) > p_today) end as next_due
    from g left join owed on owed.group_id = g.id)
  select jsonb_build_object(
    'total', (select count(*) from rows),
    'running', (select count(*) from rows where status = 'running'),
    'people', (select count(distinct m.customer_id) from rails_thrift_members m join g on g.id = m.group_id),
    'missed', (select coalesce(sum(missed), 0) from rows),
    'groups', (select coalesce(jsonb_agg(x.j order by x.missed desc, x.created_at desc), '[]'::jsonb) from (
      select jsonb_build_object('id', id, 'name', name, 'amount', to_char(amount, 'FM999999999990.00'), 'frequency', frequency, 'slots', slots, 'status', status,
        'members', members, 'missed', missed, 'round', round_now, 'next_due', next_due, 'starts_on', starts_on, 'created_at', created_at) as j, missed, created_at
      from rows order by missed desc, created_at desc offset greatest(coalesce(p_offset, 0), 0) limit least(greatest(coalesce(p_limit, 4), 1), 50)) x))
$$;

-- One of a business's thrift groups for its owner: who is in it, each round, and who has not paid.
create or replace function public.rails_thrift_partner_group(p_partner uuid, p_group uuid, p_today date)
returns jsonb language sql stable security definer set search_path = public as $$
  with g as (select * from rails_thrift_groups where id = p_group and partner_id = p_partner),
  m as (
    select mem.customer_id, mem.position, mem.joined_at,
      coalesce(nullif(btrim(coalesce(c.first_name, '') || ' ' || coalesce(c.last_name, '')), ''), 'Member') as name
    from rails_thrift_members mem join rails_customers c on c.id = mem.customer_id and c.partner_id = p_partner where mem.group_id = p_group),
  paid as (
    select pay.round, pay.payer, bool_or(t.status = 'successful') as ok, bool_or(t.status = 'pending') as waiting
    from rails_thrift_payments pay
    left join rails_transactions t on t.partner_id = pay.partner_id and t.idempotency_key = pay.idempotency_key
    where pay.group_id = p_group and pay.partner_id = p_partner group by pay.round, pay.payer),
  r as (
    select mm.position as round, mm.customer_id as recipient, mm.name, rails_thrift_due(g.starts_on, g.frequency, mm.position) as due
    from m mm cross join g where g.status = 'running' and mm.position is not null)
  select jsonb_build_object(
    'id', g.id, 'name', g.name, 'amount', to_char(g.amount, 'FM999999999990.00'), 'frequency', g.frequency, 'slots', g.slots, 'status', g.status,
    'order', g.turn_order, 'starts_on', g.starts_on, 'created_at', g.created_at,
    'members', (select coalesce(jsonb_agg(jsonb_build_object('id', m.customer_id, 'name', m.name, 'position', m.position, 'owner', m.customer_id = g.created_by,
        'missed', (select count(*) from r where r.due < p_today and r.recipient <> m.customer_id and not exists (select 1 from paid where paid.round = r.round and paid.payer = m.customer_id and paid.ok)))
        order by m.position nulls last, m.joined_at), '[]'::jsonb) from m),
    'rounds', (select coalesce(jsonb_agg(jsonb_build_object('round', r.round, 'due', r.due, 'open', r.due <= p_today, 'late', r.due < p_today, 'to', r.name, 'to_id', r.recipient,
        'paid', (select count(*) from paid where paid.round = r.round and paid.ok),
        'processing', (select count(*) from paid where paid.round = r.round and paid.waiting and not paid.ok),
        'unpaid', (select coalesce(jsonb_agg(jsonb_build_object('id', m.customer_id, 'name', m.name) order by m.position), '[]'::jsonb) from m
                   where r.due <= p_today and m.customer_id <> r.recipient and not exists (select 1 from paid where paid.round = r.round and paid.payer = m.customer_id and paid.ok)))
        order by r.round), '[]'::jsonb) from r)
  ) from g
$$;

revoke all on function public.rails_thrift_partner_groups(uuid, date, int, int) from public, anon, authenticated;
revoke all on function public.rails_thrift_partner_group(uuid, uuid, date) from public, anon, authenticated;
grant execute on function public.rails_thrift_partner_groups(uuid, date, int, int), public.rails_thrift_partner_group(uuid, uuid, date) to service_role;