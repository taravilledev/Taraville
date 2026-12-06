-- Read-only. Run against the production database BEFORE applying the Stock MVP package (B8, B5a, B5b, B6, B7, B9, B10:
-- migrations 20261206100000 … 20261206160000). Writes nothing (read only transaction, rolled back).
-- Expect "ready": true. On a database that already has the package (e.g. local), "ready" is false and "already_applied" lists it.
begin read only;
with package(version) as (values ('20261206100000'), ('20261206110000'), ('20261206120000'), ('20261206130000'),
                                 ('20261206140000'), ('20261206150000'), ('20261206160000')),
     applied as (select version from supabase_migrations.schema_migrations),
     facts as (
  select
    (select max(version) from applied) as head,
    -- B1–B4 + stock_access must already be there (issue #71).
    (select count(*) from applied where version in ('20261129100000', '20261129110000', '20261129120000', '20261129130000', '20261130100000')) as base_count,
    (select coalesce(jsonb_agg(p.version order by p.version), '[]') from package p where p.version in (select version from applied)) as already_applied,
    (select coalesce(jsonb_agg(v.version order by v.version), '[]') from applied v where v.version > '20261130100000'
       and v.version not in (select version from package)) as unexpected_later,
    (select coalesce(jsonb_agg(t order by t), '[]') from unnest(array['stock_settings', 'stock_openings', 'stock_opening_lines', 'stock_lots',
       'stock_bills', 'stock_bill_lines', 'stock_slips', 'stock_slip_lines', 'stock_cost_rows', 'stock_bill_files']) t
       where to_regclass('private.' || t) is not null) as tables_already_present,
    -- The one pre-existing function the package replaces (B5a): signature must match for CREATE OR REPLACE.
    to_regprocedure('private.stock_save_product(uuid, text, uuid, integer, boolean, bigint, uuid)') is not null as save_product_present,
    exists (select 1 from storage.buckets where id = 'stock-evidence') as bucket_present,
    (select count(*) from private.stock_products) as products,
    (select count(*) from public.projects) as projects)
select jsonb_build_object(
  'database', current_database(),
  'head', head, 'base_migrations', base_count, 'already_applied', already_applied, 'unexpected_later', unexpected_later,
  'tables_already_present', tables_already_present, 'save_product_present', save_product_present,
  'bucket_present', bucket_present, 'products', products, 'projects', projects,
  'ready', head = '20261130100000' and base_count = 5 and already_applied = '[]'::jsonb and unexpected_later = '[]'::jsonb
           and tables_already_present = '[]'::jsonb and save_product_present and not bucket_present
) as stock_mvp_preflight
from facts;
rollback;
