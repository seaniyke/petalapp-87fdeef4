create or replace function public.rails_thrift_partner_groups(p_partner uuid, p_today date, p_offset int, p_limit int)
returns jsonb language sql stable security definer set search_path = public as $$
  with g as (select * from rails_thrift_groups where partner_id = p_partner and status <> 'closed'),
  ok as (
    select distinct pay.group_id, pay.round, pay.payer
    from rails_thrift_payments pay
    join rails_transactions t on t.partner_id = pay.partner_id and t.idempotency_key = pay.idempotency_key
    where pay.partner_id = p_partner and t.status = 'successful'),
  owed as (
    select g.id as group_id,
      count(*) filter (where rails_thrift_due(g.starts_on, g.frequency, r.position) < p_today)::int as missed,
      count(*)::int as unpaid
    from g join rails_thrift_members r on r.group_id = g.id and r.position is not null
    join rails_thrift_members p on p.group_id = g.id and p.customer_id <> r.customer_id
    where g.status = 'running' and rails_thrift_due(g.starts_on, g.frequency, r.position) <= p_today
      and not exists (select 1 from ok where ok.group_id = g.id and ok.round = r.position and ok.payer = p.customer_id)
    group by g.id),
  rows as (
    select g.id, g.name, g.amount, g.frequency, g.slots, g.status, g.starts_on, g.created_at,
      (select count(*)::int from rails_thrift_members m where m.group_id = g.id) as members,
      coalesce(owed.missed, 0) as missed, coalesce(owed.unpaid, 0) as unpaid,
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
        'members', members, 'missed', missed, 'round', round_now, 'next_due', next_due, 'starts_on', starts_on, 'created_at', created_at,
        'done', status = 'running' and next_due is null and unpaid = 0) as j, missed, created_at
      from rows order by missed desc, created_at desc offset greatest(coalesce(p_offset, 0), 0) limit least(greatest(coalesce(p_limit, 4), 1), 50)) x))
$$;
revoke all on function public.rails_thrift_partner_groups(uuid, date, int, int) from public, anon, authenticated;
grant execute on function public.rails_thrift_partner_groups(uuid, date, int, int) to service_role;