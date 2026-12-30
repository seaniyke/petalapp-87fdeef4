create or replace function public.quarter_product_price_ok(p_price text)
returns boolean
language sql
immutable
set search_path = public
as $$
  select p_price is not null and p_price ~ '^[0-9]{2,3}9\.99$' and p_price::numeric between 199.99 and 2999.99;
$$;
revoke execute on function public.quarter_product_price_ok(text) from public, anon, authenticated;
grant execute on function public.quarter_product_price_ok(text) to service_role;

do $$
declare
  r record;
  v_old text;
  v_new text;
  v_seen int := 0;
begin
  for r in
    select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('quarter_decide_application', 'quarter_sign_agreement', 'quarter_open_invoice')
  loop
    v_old := pg_get_functiondef(r.oid);
    v_new := replace(v_old, 'v_product.price_usd not in (''199.99'',''499.99'',''999.99'',''1999.99'')', 'not public.quarter_product_price_ok(v_product.price_usd)');
    if v_new = v_old then raise exception 'price list not found in %', r.oid::regprocedure; end if;
    if v_new ~ '499\.99' then raise exception 'price list left behind in %', r.oid::regprocedure; end if;
    execute v_new;
    v_seen := v_seen + 1;
  end loop;
  if v_seen <> 3 then raise exception 'expected 3 functions, found %', v_seen; end if;
end $$;