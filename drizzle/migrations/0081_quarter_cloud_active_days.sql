create or replace function public.quarter_cloud_days_due(p_from date, p_to date)
returns table (partner_id uuid, day date)
language sql stable security definer set search_path = public as $$
  with win as (
    select (p_from::timestamp at time zone 'Africa/Lagos') as a, ((p_to + 1)::timestamp at time zone 'Africa/Lagos') as b
  ), used as (
    select t.partner_id, (t.created_at at time zone 'Africa/Lagos')::date as day from public.rails_transactions t, win
      where t.created_at >= win.a and t.created_at < win.b
    union
    select s.partner_id, (s.created_at at time zone 'Africa/Lagos')::date from public.rails_sessions s, win
      where s.created_at >= win.a and s.created_at < win.b
    union
    select s.partner_id, (s.last_seen_at at time zone 'Africa/Lagos')::date from public.rails_sessions s, win
      where s.last_seen_at >= win.a and s.last_seen_at < win.b
  )
  select u.partner_id, u.day
  from used u join public.rails_partners p on p.id = u.partner_id and p.status = 'active'
  where p_to - p_from between 0 and 7
    and not exists (select 1 from public.rails_partner_credits c where c.partner_id = u.partner_id and c.ref = 'cloud-' || to_char(u.day, 'YYYY-MM-DD'))
  order by u.day, u.partner_id
  limit 500
$$;
revoke all on function public.quarter_cloud_days_due(date, date) from public, anon, authenticated;
grant execute on function public.quarter_cloud_days_due(date, date) to service_role;