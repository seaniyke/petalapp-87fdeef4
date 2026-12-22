alter table public.rails_partners alter column assistant_enabled set default true;

create or replace function public.settle_quarter_launch(p_partner uuid, p_fee numeric)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_paid timestamptz;
  v_product public.quarter_products%rowtype;
  v_has_product boolean;
  v_fee numeric;
  v_bal numeric;
  v_ref text;
  v_now timestamptz := now();
begin
  select launch_paid_at into v_paid from public.rails_partners where id = p_partner for update;
  if not found then return jsonb_build_object('status','not_found'); end if;
  select * into v_product from public.quarter_products where partner_id = p_partner for update;
  v_has_product := found;
  if v_has_product then
    if v_product.state <> 'ready' or v_product.url is null or v_product.url !~ '^https://' or v_product.price_usd is null or v_product.price_usd not in ('199.99','499.99','999.99','1999.99') then
      return jsonb_build_object('status','not_ready');
    end if;
    if v_product.paid_at is not null then return jsonb_build_object('status','already','paid_at',v_product.paid_at); end if;
    v_fee := v_product.price_usd::numeric;
    v_ref := 'product:' || v_product.id::text;
  else
    if v_paid is not null then return jsonb_build_object('status','already','paid_at',v_paid); end if;
    -- The ready-made bank's own domain name: the starting price, the same as a built product's first step.
    v_fee := 199.99;
    v_ref := 'launch:' || p_partner::text;
  end if;
  if p_fee is null or p_fee <> v_fee then return jsonb_build_object('status','fee_changed'); end if;
  -- Check an earlier successful debit before checking today's balance.
  if exists (select 1 from public.rails_partner_credits where partner_id = p_partner and ref = v_ref) then
    if v_has_product then update public.quarter_products set paid_at = v_now where id = v_product.id; end if;
    update public.rails_partners set launch_paid_at = coalesce(launch_paid_at,v_now), updated_at = v_now where id = p_partner;
    return jsonb_build_object('status','already','paid_at',v_now);
  end if;
  select coalesce(sum(amount_usd),0) into v_bal from public.rails_partner_credits where partner_id = p_partner;
  if v_bal < v_fee then return jsonb_build_object('status','insufficient','balance',v_bal); end if;
  insert into public.rails_partner_credits(partner_id,amount_usd,kind,ref,details)
    values(p_partner,-v_fee,'launch',v_ref,jsonb_build_object('fee_usd',v_fee,'product_id',case when v_has_product then v_product.id else null end));
  if v_has_product then update public.quarter_products set paid_at = v_now where id = v_product.id; end if;
  update public.rails_partners set launch_paid_at = coalesce(launch_paid_at,v_now), updated_at = v_now where id = p_partner;
  return jsonb_build_object('status','paid','paid_at',v_now);
end;
$$;
revoke execute on function public.settle_quarter_launch(uuid,numeric) from public, anon, authenticated;
grant execute on function public.settle_quarter_launch(uuid,numeric) to service_role;