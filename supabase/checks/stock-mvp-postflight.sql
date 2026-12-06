-- Read-only. Run against the production database AFTER applying the Stock MVP package (20261206100000 … 20261206160000).
-- Writes nothing (read only transaction, rolled back). Expect "ok": true; any false field names what is missing.
begin read only;
with rpcs(name) as (values ('stock_attach_bill_file'), ('stock_bill'), ('stock_bills'), ('stock_check_duplicate'), ('stock_confirm_bill'),
       ('stock_confirm_opening'), ('stock_delete_bill_draft'), ('stock_detach_bill_file'), ('stock_issue'), ('stock_on_hand'),
       ('stock_open_lots'), ('stock_opening_state'), ('stock_project_cost'), ('stock_project_documents'), ('stock_reverse_bill'),
       ('stock_reverse_issue'), ('stock_reverse_opening'), ('stock_save_bill_draft'), ('stock_save_opening_draft'), ('stock_set_cutover'),
       ('stock_set_vat_rate'), ('stock_slip'), ('stock_supplier_vat_default'), ('stock_work_queue')),
     fns as (select r.name, p.oid from rpcs r left join pg_proc p on p.proname = r.name
               and p.pronamespace = 'public'::regnamespace),
     facts as (
  select
    (select max(version) from supabase_migrations.schema_migrations) as head,
    (select count(*) from supabase_migrations.schema_migrations where version between '20261206100000' and '20261206160000') as package_count,
    (select coalesce(jsonb_agg(t order by t), '[]') from unnest(array['stock_settings', 'stock_openings', 'stock_opening_lines', 'stock_lots',
       'stock_bills', 'stock_bill_lines', 'stock_slips', 'stock_slip_lines', 'stock_cost_rows', 'stock_bill_files']) t
       where to_regclass('private.' || t) is null) as tables_missing,
    (select coalesce(jsonb_agg(name order by name), '[]') from fns where oid is null) as rpcs_missing,
    (select coalesce(jsonb_agg(name order by name), '[]') from fns where oid is not null
       and not has_function_privilege('authenticated', oid, 'execute')) as rpcs_not_granted,
    (select coalesce(jsonb_agg(name order by name), '[]') from fns where oid is not null
       and has_function_privilege('anon', oid, 'execute')) as rpcs_open_to_anon,
    (select count(*) from private.stock_settings) as settings_rows,
    (select public = false from storage.buckets where id = 'stock-evidence') as bucket_private,
    (select count(*) from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname like 'stock_evidence%') as bucket_policies,
    -- B5a replaced this pre-existing function; the new body refuses unit/decimal changes once Lots exist.
    (select prosrc like '%stock_lots%' from pg_proc where oid = to_regprocedure('private.stock_save_product(uuid, text, uuid, integer, boolean, bigint, uuid)')) as save_product_replaced,
    (select count(*) from private.stock_bills) + (select count(*) from private.stock_lots) + (select count(*) from private.stock_cost_rows) as stock_rows)
select jsonb_build_object(
  'database', current_database(), 'head', head, 'package_count', package_count, 'tables_missing', tables_missing,
  'rpcs_missing', rpcs_missing, 'rpcs_not_granted', rpcs_not_granted, 'rpcs_open_to_anon', rpcs_open_to_anon,
  'settings_rows', settings_rows, 'bucket_private', bucket_private, 'bucket_policies', bucket_policies,
  'save_product_replaced', save_product_replaced, 'stock_rows', stock_rows,
  'ok', head = '20261206160000' and package_count = 7 and tables_missing = '[]'::jsonb and rpcs_missing = '[]'::jsonb
        and rpcs_not_granted = '[]'::jsonb and rpcs_open_to_anon = '[]'::jsonb and settings_rows = 1
        and coalesce(bucket_private, false) and bucket_policies = 7 and coalesce(save_product_replaced, false)
) as stock_mvp_postflight
from facts;
rollback;
