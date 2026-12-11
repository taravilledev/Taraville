-- Disposable local PostgreSQL ONLY, after all migrations. Every write is rolled back.
-- ADR 0084: an unused House Model and its web content can be deleted; one that a Plot uses cannot.
\set ON_ERROR_STOP on
begin;
do $$ begin
  if current_user <> 'postgres' then raise exception 'Run in the disposable local database as postgres'; end if;
end $$;
create function pg_temp.expect_error(p_sql text, p_state text, p_message text) returns void language plpgsql as $$
declare v_state text; v_message text;
begin
  begin
    execute p_sql;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_message = message_text;
    if v_state <> p_state or v_message <> p_message then raise exception 'Unexpected failure: [%] %', v_state, v_message; end if;
    return;
  end;
  raise exception 'Expected failure [%] % but operation succeeded', p_state, p_message;
end $$;
create function pg_temp.as_user(p_id text) returns void language sql as $$ select set_config('request.jwt.claim.sub', p_id, true) $$;
insert into auth.users(id) values ('9d000000-0000-4000-a000-000000000001'), ('9d000000-0000-4000-a000-000000000002'), ('9d000000-0000-4000-a000-000000000003');
insert into public.staff(id, full_name, role, is_active) values
 ('9d000000-0000-4000-a000-000000000001', 'Delete Executive', 'executive', true),
 ('9d000000-0000-4000-a000-000000000002', 'Delete Catalog', 'sale', true),
 ('9d000000-0000-4000-a000-000000000003', 'Delete Nobody', 'sale', true)
on conflict (id) do update set full_name = excluded.full_name, role = excluded.role, is_active = excluded.is_active;
insert into private.sales_capabilities(staff_id, action, enabled, scope, changed_by) values
 ('9d000000-0000-4000-a000-000000000002', 'catalog.manage', true, 'all', '9d000000-0000-4000-a000-000000000001'),
 ('9d000000-0000-4000-a000-000000000002', 'website.manage', false, 'all', '9d000000-0000-4000-a000-000000000001'),
 ('9d000000-0000-4000-a000-000000000003', 'catalog.manage', false, 'all', '9d000000-0000-4000-a000-000000000001');
insert into private.sales_house_models(id, brand, code, name, published_at, created_by) values
 ('9d000000-0000-4000-b000-000000000001', 'BAAN_KUNAPAP', 'DEL-WEB', 'With web page', now(), '9d000000-0000-4000-a000-000000000001'),
 ('9d000000-0000-4000-b000-000000000002', 'BAAN_KUNAPAP', 'DEL-PLAIN', 'No web page', null, '9d000000-0000-4000-a000-000000000001'),
 ('9d000000-0000-4000-b000-000000000003', 'TARAVILLE', 'DEL-USED', 'Used by a plot', null, '9d000000-0000-4000-a000-000000000001');
insert into private.sales_web_house_models(house_model_id, status, updated_by) values
 ('9d000000-0000-4000-b000-000000000001', 'published', '9d000000-0000-4000-a000-000000000001'),
 ('9d000000-0000-4000-b000-000000000003', 'draft', '9d000000-0000-4000-a000-000000000001');
insert into private.sales_developments(id, name, created_by) values ('9d000000-0000-4000-c000-000000000001', 'Delete check', '9d000000-0000-4000-a000-000000000001');
insert into private.sales_units(development_id, code, house_model_id, created_by) values
 ('9d000000-0000-4000-c000-000000000001', 'P1', '9d000000-0000-4000-b000-000000000003', '9d000000-0000-4000-a000-000000000001');
do $$ begin
  if has_function_privilege('anon', 'public.sales_delete_house_model(uuid,bigint,uuid)', 'execute') then raise exception 'anon may not execute'; end if;
end $$;

set local role authenticated;
select pg_temp.as_user('9d000000-0000-4000-a000-000000000003');
select pg_temp.expect_error($q$select public.sales_delete_house_model('9d000000-0000-4000-b000-000000000002',1,gen_random_uuid())$q$, '42501', 'sales_permission_denied');
select pg_temp.as_user('9d000000-0000-4000-a000-000000000002');
select pg_temp.expect_error($q$select public.sales_delete_house_model('9d000000-0000-4000-b000-000000000002',2,gen_random_uuid())$q$, 'PT409', 'stale_house_model');
select pg_temp.expect_error($q$select public.sales_delete_house_model('9d000000-0000-4000-b000-000000000001',1,gen_random_uuid())$q$, '42501', 'house_model_has_web_page');
select public.sales_delete_house_model('9d000000-0000-4000-b000-000000000002',1,'9d000000-0000-4000-d000-000000000001');
select public.sales_delete_house_model('9d000000-0000-4000-b000-000000000002',1,'9d000000-0000-4000-d000-000000000001'); -- replay
select pg_temp.expect_error($q$select public.sales_delete_house_model('9d000000-0000-4000-b000-000000000002',1,gen_random_uuid())$q$, '22023', 'house_model_unavailable');
select pg_temp.as_user('9d000000-0000-4000-a000-000000000001');
select pg_temp.expect_error($q$select public.sales_delete_house_model('9d000000-0000-4000-b000-000000000003',1,gen_random_uuid())$q$, '22023', 'house_model_in_use');
select public.sales_delete_house_model('9d000000-0000-4000-b000-000000000001',1,gen_random_uuid());
reset role;
do $$ begin
  if exists(select 1 from private.sales_house_models where code in ('DEL-WEB','DEL-PLAIN')) then raise exception 'deleted models must be gone'; end if;
  if exists(select 1 from private.sales_web_house_models where house_model_id = '9d000000-0000-4000-b000-000000000001') then raise exception 'web content must be gone'; end if;
  if not exists(select 1 from private.sales_web_house_models where house_model_id = '9d000000-0000-4000-b000-000000000003') then raise exception 'a refused delete must keep the web content'; end if;
  if (select count(*) from private.sales_events where action = 'house_model.delete' and actor_id::text like '9d000000%') <> 2 then raise exception 'one event per delete'; end if;
  if not exists(select 1 from private.sales_events where action = 'house_model.delete' and detail->'model'->>'code' = 'DEL-WEB' and detail->'web'->>'status' = 'published') then raise exception 'the event keeps what was deleted'; end if;
end $$;
rollback;
\echo 'house-model-delete ok'
