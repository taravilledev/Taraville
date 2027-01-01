-- Disposable local PostgreSQL ONLY, after all migrations (supabase migration up on the local stack).
-- Run only inside begin ... rollback (audit triggers make leftovers undeletable). No remote execution.
-- BKP Stock MVP B5b: bill attachments (storage matrix, attach, detach, stock_bill.files, cascade).
-- This session does not load safeupdate (PostgREST sessions do): scripts/stock-foundation.check.mts section 10 covers attach and detach over HTTP.
\set ON_ERROR_STOP on
begin;
do $$ begin
  if current_user <> 'postgres' then raise exception 'Run in the disposable local database as postgres'; end if;
end $$;

create function pg_temp.expect_error(p_sql text, p_state text, p_message text default null)
returns void language plpgsql as $$
declare v_state text; v_message text;
begin
  begin
    execute p_sql;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_message = message_text;
    if v_state <> p_state or (p_message is not null and v_message <> p_message) then
      raise exception 'Unexpected failure: [%] %, wanted [%] % for %', v_state, v_message, p_state, p_message, p_sql;
    end if;
    return;
  end;
  raise exception 'Expected failure [%] % but operation succeeded: %', p_state, p_message, p_sql;
end $$;
create function pg_temp.as_user(p_id text) returns void language sql as $$ select set_config('request.jwt.claim.sub', p_id, true) $$;
create function pg_temp.ok(p_cond boolean, p_msg text) returns void language plpgsql as $$
begin if p_cond is not true then raise exception 'FAILED: %', p_msg; end if; end $$;
-- Simulates a finished browser upload (postgres bypasses the storage policies; the policies are tested separately below).
create function pg_temp.obj(p_name text, p_mime text default 'image/png', p_size integer default 1234) returns text language plpgsql as $$
begin
  insert into storage.objects (bucket_id, name, metadata) values ('stock-evidence', p_name, jsonb_build_object('mimetype', p_mime, 'size', p_size));
  return p_name;
end $$;
create function pg_temp.path(p_bill uuid, p_ext text default 'png') returns text language sql as $$
  select p_bill::text || '/bill/' || gen_random_uuid()::text || '.' || p_ext $$;
create function pg_temp.save(p_hdr jsonb, p_lines jsonb) returns jsonb language sql as $$
  select public.stock_save_bill_draft(null, null, p_hdr, p_lines, gen_random_uuid()) $$;
create function pg_temp.draft(p_no text) returns uuid language sql as $$
  select (pg_temp.save(jsonb_build_object('supplier_id', '97400000-0000-4000-a000-000000000001', 'supplier_bill_no', p_no,
    'bill_date', ((now() at time zone 'Asia/Bangkok')::date)::text, 'vat_mode', 'none', 'invoice_vat_cents', '0'),
    jsonb_build_array(jsonb_build_object('kind', 'material', 'product_id', '97300000-0000-4000-a000-000000000001', 'quantity', '1', 'unit_price_centi', '10000')))->>'id')::uuid $$;
create function pg_temp.confirm(p_id uuid) returns void language sql as $$
  select public.stock_confirm_bill(p_id, (public.stock_bill(p_id)->>'version')::bigint, false, null, null, gen_random_uuid()) $$;
create function pg_temp.attach(p_bill uuid, p_path text) returns jsonb language sql as $$
  select public.stock_attach_bill_file(p_bill, p_path, gen_random_uuid()) $$;
create function pg_temp.files(p_bill uuid) returns jsonb language sql as $$ select public.stock_bill(p_bill)->'files' $$;

-- 1 Sale (no grant), 2 Executive, 3 Staff with every grant, 4 receive+view without cost_view, 5 cost_view+view without receive.
insert into auth.users(id) values ('97000000-0000-4000-a000-000000000001'), ('97000000-0000-4000-a000-000000000002'), ('97000000-0000-4000-a000-000000000003'),
 ('97000000-0000-4000-a000-000000000004'), ('97000000-0000-4000-a000-000000000005');
insert into public.staff(id, full_name, role, is_active) values
 ('97000000-0000-4000-a000-000000000001', 'Files Sale', 'sale', true), ('97000000-0000-4000-a000-000000000002', 'Files Executive', 'executive', true),
 ('97000000-0000-4000-a000-000000000003', 'Files Full', 'sale', true), ('97000000-0000-4000-a000-000000000004', 'Files No cost view', 'sale', true),
 ('97000000-0000-4000-a000-000000000005', 'Files No receive', 'sale', true)
on conflict (id) do update set full_name = excluded.full_name, role = excluded.role, is_active = excluded.is_active;
-- ADR 0080: Staff (stored 'sale') holds every default grant. These fixtures model people with no grants: switch every action off,
-- then each case below enables only what it tests.
insert into private.sales_capabilities(staff_id, action, enabled, scope, changed_by)
select s.id, a, false, 'all', s.id from public.staff s cross join unnest(array['case.view','case.create','case.edit','financial.view','financial.prepare','financial.confirm','receipt.issue','receipt.cancel','refund.request','refund.approve','refund.pay','contract.sign','contract.amend','contract.cancel','billing.issue','acceptance.record','catalog.manage','stock.view','stock.cost_view','stock.receive','stock.issue','stock.product.maintain','stock.supplier.maintain','stock.project.maintain','website.manage']) a
where s.role = 'sale' and s.id::text like '97000000-%'
on conflict (staff_id, action) do update set enabled = false, scope = 'all';


-- Clean slate inside this transaction only (child tables first).
delete from private.stock_bill_files;
delete from private.stock_cost_rows;
delete from private.stock_slip_lines;
delete from private.stock_slips;
delete from private.stock_lots;
delete from private.stock_bill_lines;
delete from private.stock_bills;
delete from private.stock_opening_lines;
delete from private.stock_openings;
update private.stock_settings set cutover_date = null, vat_rate_bp = 700, opening_confirmed_at = null, cutover_locked_at = null, version = 1;
insert into private.stock_units (id, label) values ('97200000-0000-4000-a000-000000000001', 'fixture files unit');
insert into private.stock_products (id, name, unit_id, qty_decimals, is_active, created_by) values
 ('97300000-0000-4000-a000-000000000001', 'Files whole', '97200000-0000-4000-a000-000000000001', 0, true, '97000000-0000-4000-a000-000000000002');
insert into private.stock_suppliers (id, name, is_active, created_by) values ('97400000-0000-4000-a000-000000000001', 'Files supplier', true, '97000000-0000-4000-a000-000000000002');

-- Shape and privileges.
do $$ declare v_sig text;
begin
  foreach v_sig in array array['stock_attach_bill_file(uuid,text,uuid)', 'stock_detach_bill_file(uuid,text,uuid)'] loop
    if has_function_privilege('anon', 'public.' || v_sig, 'EXECUTE') or has_function_privilege('public', 'public.' || v_sig, 'EXECUTE')
      or has_function_privilege('anon', 'private.' || v_sig, 'EXECUTE') or has_function_privilege('public', 'private.' || v_sig, 'EXECUTE') then
      raise exception '% must not be executable by anon or public', v_sig;
    end if;
    if not has_function_privilege('authenticated', 'public.' || v_sig, 'EXECUTE') or not has_function_privilege('authenticated', 'private.' || v_sig, 'EXECUTE') then
      raise exception '% must be executable by authenticated', v_sig;
    end if;
  end loop;
  if has_function_privilege('anon', 'private.stock_evidence_allowed(text,boolean)', 'EXECUTE') then raise exception 'stock_evidence_allowed must not be executable by anon'; end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'
    and p.proname in ('stock_attach_bill_file', 'stock_detach_bill_file') and p.prosecdef) then raise exception 'Public wrappers must be security invoker'; end if;
  if has_table_privilege('authenticated', 'private.stock_bill_files', 'SELECT') or has_table_privilege('anon', 'private.stock_bill_files', 'SELECT')
    or has_table_privilege('authenticated', 'private.stock_bill_files', 'INSERT') then raise exception 'API roles must not touch stock_bill_files'; end if;
  if not exists (select 1 from storage.buckets where id = 'stock-evidence' and not public and file_size_limit = 10485760
    and allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']) then
    raise exception 'stock-evidence bucket must exist, be private, 10 MB, four mime types';
  end if;
end $$;
do $$ begin
  set local role anon;
  perform pg_temp.expect_error($q$select public.stock_attach_bill_file(gen_random_uuid(), 'x', gen_random_uuid())$q$, '42501');
  perform pg_temp.expect_error($q$select public.stock_detach_bill_file(gen_random_uuid(), null, gen_random_uuid())$q$, '42501');
  reset role;
end $$;

-- Grants and the confirmed opening.
set local role authenticated;
select pg_temp.as_user('97000000-0000-4000-a000-000000000002');
select public.sales_set_capability(a.id::uuid, c, 'all', true, gen_random_uuid())
from (values ('97000000-0000-4000-a000-000000000003', array['stock.view', 'stock.cost_view', 'stock.receive']),
  ('97000000-0000-4000-a000-000000000004', array['stock.view', 'stock.receive']),
  ('97000000-0000-4000-a000-000000000005', array['stock.view', 'stock.cost_view'])) a(id, caps), unnest(a.caps) c;
select public.stock_set_cutover('2026-11-01', 1, gen_random_uuid());
do $$ declare v_r jsonb;
begin
  v_r := public.stock_save_opening_draft(null, null, '[]'::jsonb, gen_random_uuid());
  perform public.stock_confirm_opening((v_r->>'id')::uuid, (v_r->>'version')::bigint, null, null, gen_random_uuid());
end $$;
reset role;

-- Fixtures (as postgres: builds bills as the full-grant user, objects as the browser would have uploaded them).
create temp table fx (k text primary key, v text);
grant all on fx to authenticated;
do $$ declare v_draft uuid; v_conf uuid;
begin
  set local role authenticated;
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000003');
  v_draft := pg_temp.draft('F-DRAFT'); v_conf := pg_temp.draft('F-CONF'); perform pg_temp.confirm(v_conf);
  reset role;
  insert into fx values ('draft', v_draft::text), ('conf', v_conf::text);
end $$;

-- stock_evidence_allowed matrix (read: cost_view; write: also receive, bill not reversed; shape and bill must exist).
do $$ declare v_d uuid := (select v::uuid from fx where k = 'draft'); v_c uuid := (select v::uuid from fx where k = 'conf'); v_p text;
begin
  v_p := pg_temp.path(v_d);
  set local role authenticated;
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000003');
  perform pg_temp.ok(private.stock_evidence_allowed(v_p, false) and private.stock_evidence_allowed(v_p, true), 'full user reads and writes a draft path');
  perform pg_temp.ok(private.stock_evidence_allowed(pg_temp.path(v_c, 'pdf'), true), 'full user writes a confirmed bill path');
  perform pg_temp.ok(not private.stock_evidence_allowed(pg_temp.path(gen_random_uuid()), false), 'unknown bill refused');
  perform pg_temp.ok(not private.stock_evidence_allowed(v_d::text || '/payment/' || gen_random_uuid()::text || '.png', false), 'wrong category refused');
  perform pg_temp.ok(not private.stock_evidence_allowed(v_d::text || '/bill/' || gen_random_uuid()::text || '.gif', false), 'wrong extension refused');
  perform pg_temp.ok(not private.stock_evidence_allowed(v_d::text || '/bill/../x.png', false), 'traversal refused');
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000004');
  perform pg_temp.ok(not private.stock_evidence_allowed(v_p, false) and not private.stock_evidence_allowed(v_p, true), 'receive without cost_view neither reads nor writes');
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000005');
  perform pg_temp.ok(private.stock_evidence_allowed(v_p, false) and not private.stock_evidence_allowed(v_p, true), 'cost_view without receive reads only');
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000001');
  perform pg_temp.ok(not private.stock_evidence_allowed(v_p, false), 'sale with no grant refused');
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000002');
  perform pg_temp.ok(private.stock_evidence_allowed(v_p, true), 'executive writes');
  reset role;
end $$;

-- Real storage policies: insert as authenticated, no update, no delete.
do $$ declare v_d uuid := (select v::uuid from fx where k = 'draft'); v_n text := pg_temp.path((select v::uuid from fx where k = 'draft')); v_cnt bigint;
begin
  set local role authenticated;
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000004');
  perform pg_temp.expect_error(format($q$insert into storage.objects (bucket_id, name, metadata) values ('stock-evidence', %L, '{}')$q$, v_n), '42501');
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000005');
  perform pg_temp.expect_error(format($q$insert into storage.objects (bucket_id, name, metadata) values ('stock-evidence', %L, '{}')$q$, v_n), '42501');
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000003');
  insert into storage.objects (bucket_id, name, metadata) values ('stock-evidence', v_n, '{"mimetype":"image/png","size":10}');
  update storage.objects set name = name || 'x' where bucket_id = 'stock-evidence' and name = v_n;
  get diagnostics v_cnt = row_count;
  perform pg_temp.ok(v_cnt = 0, 'update of a stock-evidence object touches no row');
  -- As the Storage API does it: without this setting Supabase refuses every direct delete, whatever our policies say.
  perform set_config('storage.allow_delete_query', 'true', true);
  delete from storage.objects where bucket_id = 'stock-evidence' and name = v_n;
  perform set_config('storage.allow_delete_query', 'false', true);
  perform pg_temp.ok((select count(*) from storage.objects where bucket_id = 'stock-evidence' and name = v_n) = 1, 'the object survives a delete attempt');
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000004');
  perform pg_temp.ok((select count(*) from storage.objects where bucket_id = 'stock-evidence' and name = v_n) = 0, 'no cost_view reads nothing');
  reset role;
end $$;

-- Attach: refusals.
do $$ declare v_d uuid := (select v::uuid from fx where k = 'draft'); v_p text; v_other text;
begin
  v_p := pg_temp.obj(pg_temp.path(v_d));
  set local role authenticated;
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000001');
  perform pg_temp.expect_error(format($q$select pg_temp.attach(%L, %L)$q$, v_d, v_p), '42501', 'sales_permission_denied');
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000004');
  perform pg_temp.expect_error(format($q$select pg_temp.attach(%L, %L)$q$, v_d, v_p), '42501', 'sales_permission_denied');
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000005');
  perform pg_temp.expect_error(format($q$select pg_temp.attach(%L, %L)$q$, v_d, v_p), '42501', 'sales_permission_denied');
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000003');
  perform pg_temp.expect_error(format($q$select pg_temp.attach(%L, %L)$q$, gen_random_uuid(), v_p), '42501', 'bill_unavailable');
  -- wrong prefix: object of another bill
  v_other := (select v from fx where k = 'conf');
  perform pg_temp.expect_error(format($q$select pg_temp.attach(%L, %L)$q$, v_other, v_p), '22023', 'evidence_required');
  -- missing object, bad shape, null path
  perform pg_temp.expect_error(format($q$select pg_temp.attach(%L, %L)$q$, v_d, pg_temp.path(v_d)), '22023', 'evidence_required');
  perform pg_temp.expect_error(format($q$select pg_temp.attach(%L, %L)$q$, v_d, v_d::text || '/bill/x.png'), '22023', 'evidence_required');
  perform pg_temp.expect_error(format($q$select pg_temp.attach(%L, null)$q$, v_d), '22023', 'evidence_required');
  reset role;
end $$;

-- Attach: success, replay, duplicate, many files, order, listing, audit, version untouched.
do $$ declare v_d uuid := (select v::uuid from fx where k = 'draft'); v_p1 text; v_p2 text; v_req uuid := gen_random_uuid(); v_a jsonb; v_b jsonb; v_ver bigint;
begin
  v_p1 := pg_temp.obj(pg_temp.path(v_d)); v_p2 := pg_temp.obj(pg_temp.path(v_d, 'pdf'), 'application/pdf', 5000);
  set local role authenticated;
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000003');
  v_ver := (public.stock_bill(v_d)->>'version')::bigint;
  perform pg_temp.ok(public.stock_bill(v_d)->'files' = '[]'::jsonb and (public.stock_bill(v_d)->>'can_attach')::boolean and (public.stock_bill(v_d)->>'can_detach')::boolean,
    'empty list, draft actor can attach and detach');
  v_a := public.stock_attach_bill_file(v_d, v_p1, v_req);
  v_b := public.stock_attach_bill_file(v_d, v_p1, v_req);
  perform pg_temp.ok(v_a = v_b and v_a ? 'id', 'same request id replays the same result');
  perform pg_temp.ok(jsonb_array_length(pg_temp.files(v_d)) = 1, 'replay did not add a second row');
  perform pg_temp.expect_error(format($q$select pg_temp.attach(%L, %L)$q$, v_d, v_p1), '22023', 'file_already_attached');
  perform pg_temp.attach(v_d, v_p2);
  perform pg_temp.ok(jsonb_array_length(pg_temp.files(v_d)) = 2, 'many files per bill');
  -- now() is fixed inside this transaction, so age the first file to make "oldest first" observable.
  reset role; update private.stock_bill_files set attached_at = attached_at - interval '1 minute' where path = v_p1;
  set local role authenticated; perform pg_temp.as_user('97000000-0000-4000-a000-000000000003');
  perform pg_temp.ok(pg_temp.files(v_d)->0->>'path' = v_p1 and pg_temp.files(v_d)->0->>'mime' = 'image/png' and (pg_temp.files(v_d)->0->>'size_bytes')::bigint = 1234
    and pg_temp.files(v_d)->1->>'mime' = 'application/pdf' and pg_temp.files(v_d)->0->>'attached_by_name' = 'Files Full', 'oldest first with mime, size and uploader');
  perform pg_temp.ok((public.stock_bill(v_d)->>'version')::bigint = v_ver, 'attach does not change the bill version');
  reset role;
  perform pg_temp.ok((select count(*) from private.sales_events where action = 'stock.bill.file.attach' and detail->>'entity_id' = v_d::text) = 2, 'two attach audit rows');
  -- A viewer without cost_view sees no files.
  set local role authenticated;
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000004');
  perform pg_temp.ok(public.stock_bill(v_d)->'files' = '[]'::jsonb and not (public.stock_bill(v_d)->>'can_attach')::boolean, 'no cost_view: no files, no can_attach');
  reset role;
end $$;

-- Detach on a draft: no reason needed, anyone who may attach, excluded from the list afterwards, replay, double detach.
do $$ declare v_d uuid := (select v::uuid from fx where k = 'draft'); v_f uuid; v_req uuid := gen_random_uuid(); v_a jsonb; v_ver bigint;
begin
  set local role authenticated;
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000003');
  v_f := (pg_temp.files(v_d)->0->>'id')::uuid; v_ver := (public.stock_bill(v_d)->>'version')::bigint;
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000004');
  perform pg_temp.expect_error(format($q$select public.stock_detach_bill_file(%L, null, gen_random_uuid())$q$, v_f), '42501', 'sales_permission_denied');
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000005');
  perform pg_temp.expect_error(format($q$select public.stock_detach_bill_file(%L, null, gen_random_uuid())$q$, v_f), '42501', 'sales_permission_denied');
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000003');
  perform pg_temp.expect_error($q$select public.stock_detach_bill_file(gen_random_uuid(), null, gen_random_uuid())$q$, '42501', 'file_unavailable');
  v_a := public.stock_detach_bill_file(v_f, null, v_req);
  perform pg_temp.ok(v_a = public.stock_detach_bill_file(v_f, null, v_req), 'detach replays');
  perform pg_temp.ok(jsonb_array_length(pg_temp.files(v_d)) = 1 and pg_temp.files(v_d)->0->>'id' <> v_f::text, 'stock_bill.files excludes the detached file');
  perform pg_temp.expect_error(format($q$select public.stock_detach_bill_file(%L, null, gen_random_uuid())$q$, v_f), '22023', 'file_already_detached');
  perform pg_temp.ok((public.stock_bill(v_d)->>'version')::bigint = v_ver, 'detach does not change the bill version');
  perform pg_temp.expect_error(format($q$select public.stock_detach_bill_file(%L, %L, gen_random_uuid())$q$, (pg_temp.files(v_d)->0->>'id')::uuid, repeat('x', 501)), '22023', 'invalid_reason');
  reset role;
  perform pg_temp.ok((select detached_by = '97000000-0000-4000-a000-000000000003' and detach_reason is null from private.stock_bill_files where id = v_f), 'detach row records who');
  perform pg_temp.ok((select count(*) from private.sales_events where action = 'stock.bill.file.detach' and detail->>'file_id' = v_f::text) = 1, 'one detach audit row');
  -- The object stays in storage.
  perform pg_temp.ok((select count(*) from storage.objects where bucket_id = 'stock-evidence' and name = (select path from private.stock_bill_files where id = v_f)) = 1, 'object stays after detach');
end $$;

-- Confirmed bill: attach allowed; detach Executive only with a reason.
do $$ declare v_c uuid := (select v::uuid from fx where k = 'conf'); v_p text; v_f uuid;
begin
  v_p := pg_temp.obj(pg_temp.path(v_c, 'jpg'), 'image/jpeg', 99);
  set local role authenticated;
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000003');
  v_f := (pg_temp.attach(v_c, v_p)->>'id')::uuid;
  perform pg_temp.ok((public.stock_bill(v_c)->>'can_attach')::boolean and not (public.stock_bill(v_c)->>'can_detach')::boolean, 'confirmed: staff can attach, cannot detach');
  perform pg_temp.expect_error(format($q$select public.stock_detach_bill_file(%L, 'wrong photo', gen_random_uuid())$q$, v_f), '42501', 'executive_required');
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000002');
  perform pg_temp.ok((public.stock_bill(v_c)->>'can_detach')::boolean, 'confirmed: executive can detach');
  perform pg_temp.expect_error(format($q$select public.stock_detach_bill_file(%L, null, gen_random_uuid())$q$, v_f), '22023', 'invalid_reason');
  perform pg_temp.expect_error(format($q$select public.stock_detach_bill_file(%L, '   ', gen_random_uuid())$q$, v_f), '22023', 'invalid_reason');
  perform pg_temp.expect_error(format($q$select public.stock_detach_bill_file(%L, %L, gen_random_uuid())$q$, v_f, repeat('x', 501)), '22023', 'invalid_reason');
  perform public.stock_detach_bill_file(v_f, ' wrong photo ', gen_random_uuid());
  reset role;
  perform pg_temp.ok((select detach_reason = 'wrong photo' and detached_by = '97000000-0000-4000-a000-000000000002' from private.stock_bill_files where id = v_f), 'reason trimmed and stored');
  -- Reversed (set directly): attach and detach refused, listing still readable, flags off.
  v_p := pg_temp.obj(pg_temp.path(v_c));
  set local role authenticated;
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000003');
  v_f := (pg_temp.attach(v_c, v_p)->>'id')::uuid;
  reset role;
  update private.stock_bills set reversed_at = now(), reversed_by = '97000000-0000-4000-a000-000000000002', reversal_reason = 'fixture' where id = v_c;
  v_p := pg_temp.obj(pg_temp.path(v_c));
  set local role authenticated;
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000002');
  perform pg_temp.expect_error(format($q$select pg_temp.attach(%L, %L)$q$, v_c, v_p), '22023', 'bill_reversed');
  perform pg_temp.expect_error(format($q$select public.stock_detach_bill_file(%L, 'x', gen_random_uuid())$q$, v_f), '22023', 'bill_reversed');
  perform pg_temp.ok(jsonb_array_length(pg_temp.files(v_c)) = 1 and not (public.stock_bill(v_c)->>'can_attach')::boolean and not (public.stock_bill(v_c)->>'can_detach')::boolean,
    'reversed: files readable, nothing changeable');
  perform pg_temp.ok(not private.stock_evidence_allowed(pg_temp.path(v_c), true) and private.stock_evidence_allowed(pg_temp.path(v_c), false), 'reversed: storage write refused, read allowed');
  reset role;
end $$;

-- Deleting a draft drops its links; the objects stay.
do $$ declare v_x uuid; v_p text;
begin
  set local role authenticated;
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000003');
  v_x := pg_temp.draft('F-DEL');
  reset role;
  v_p := pg_temp.obj(pg_temp.path(v_x));
  set local role authenticated;
  perform pg_temp.as_user('97000000-0000-4000-a000-000000000003');
  perform pg_temp.attach(v_x, v_p);
  perform public.stock_delete_bill_draft(v_x, (public.stock_bill(v_x)->>'version')::bigint, gen_random_uuid());
  reset role;
  perform pg_temp.ok((select count(*) from private.stock_bill_files where bill_id = v_x) = 0, 'deleting a draft drops its file links');
  perform pg_temp.ok((select count(*) from storage.objects where bucket_id = 'stock-evidence' and name = v_p) = 1, 'the object stays in storage');
end $$;

select 'PASS: Stock bill files: storage matrix, attach, detach, listing, reversed, draft cascade' as result;
