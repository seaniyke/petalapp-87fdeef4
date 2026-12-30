alter table public.rails_partners drop constraint if exists rails_partners_product_type_check;
alter table public.rails_partners add constraint rails_partners_product_type_check check (product_type in ('thrift', 'remittance'));
create index if not exists rails_crypto_checkouts_customer_reference_idx on public.rails_crypto_checkouts (customer_id, reference, created_at desc);