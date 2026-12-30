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
    'rounds', (select coalesce(jsonb_agg(jsonb_build_object('round', r.round, 'due', r.due, 'open', r.due <= p_today, 'to', case when r.name = '' then 'Member' else r.name end, 'yours', r.recipient = p_customer,
        'paid', (select count(*) from paid where paid.round = r.round and paid.ok),
        'state', case when r.recipient = p_customer then 'yours'
                      when exists (select 1 from paid where paid.round = r.round and paid.payer = p_customer and paid.ok) then 'paid'
                      when exists (select 1 from paid where paid.round = r.round and paid.payer = p_customer and paid.waiting) then 'processing'
                      when r.due <= p_today then 'due' else 'upcoming' end) order by r.round), '[]'::jsonb) from r)
  ) end from g
$$;
revoke all on function public.rails_thrift_view(uuid, uuid, uuid, date) from public, anon, authenticated;
grant execute on function public.rails_thrift_view(uuid, uuid, uuid, date) to service_role;