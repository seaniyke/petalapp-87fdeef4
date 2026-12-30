alter table public.rails_partners
  add column if not exists web_host text,
  add column if not exists web_host_status text;

alter table public.rails_partners
  add constraint rails_partners_web_host_shape check (web_host is null or (web_host = lower(web_host) and web_host !~ '[\s/:]' and length(web_host) between 4 and 253)),
  add constraint rails_partners_web_host_not_app check (web_host is null or site_host is null or web_host <> site_host);

create unique index if not exists rails_partners_web_host_key on public.rails_partners (web_host) where web_host is not null;

-- One address belongs to one business, whichever of the two it is used as.
create or replace function public.rails_partner_hosts_distinct() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.web_host is not null and exists (select 1 from public.rails_partners p where p.id <> new.id and p.site_host = new.web_host) then
    raise exception 'address already used by another business' using errcode = '23505';
  end if;
  if new.site_host is not null and exists (select 1 from public.rails_partners p where p.id <> new.id and p.web_host = new.site_host) then
    raise exception 'address already used by another business' using errcode = '23505';
  end if;
  return new;
end $$;
revoke all on function public.rails_partner_hosts_distinct() from public, anon, authenticated;

drop trigger if exists rails_partner_hosts_distinct on public.rails_partners;
create trigger rails_partner_hosts_distinct before insert or update of site_host, web_host on public.rails_partners
  for each row execute function public.rails_partner_hosts_distinct();