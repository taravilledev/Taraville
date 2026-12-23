-- Disposable local PostgreSQL ONLY, after local-bootstrap.sql and all migrations.
-- No remote execution. All fixtures roll back.
\set ON_ERROR_STOP on
begin;
do $$ begin
  if current_user <> 'postgres' then raise exception 'Run in the disposable local database as postgres'; end if;
end $$;

insert into auth.users(id) values ('87000000-0000-4000-a000-000000000001');
insert into public.staff(id, full_name, role, is_active) values
 ('87000000-0000-4000-a000-000000000001', 'Local contact Sale', 'sale', true)
on conflict (id) do update set full_name = excluded.full_name, role = excluded.role, is_active = excluded.is_active;
select set_config('request.jwt.claim.sub', '87000000-0000-4000-a000-000000000001', true);

-- One lead with four projects: 1 untouched, 2 renamed by staff on the project, 3 signed, 4 cancelled.
set local role authenticated;
do $$
declare v_lead public.leads; v_project public.projects; v_n int;
begin
  select * into v_lead from public.walkin_create_lead_with_privacy('88000000-0000-4000-a000-000000000001', 'BAAN_KUNAPAP',
    '{"first_name":"คุณตัวอย่าง","phone":"0800000001"}', '{}', '87000000-0000-4000-a000-000000000001', 'walkin-live-2026-10-30.1', true, true, false);
  perform set_config('test.lead', v_lead.id::text, true);
  for v_n in 1..4 loop
    select version into v_lead.version from public.leads where id = v_lead.id;
    select * into v_project from public.walkin_open_project(v_lead.id, v_lead.version, ('89000000-0000-4000-a000-00000000000' || v_n)::uuid);
    perform set_config('test.c' || v_n, public.sales_create_case(v_lead.id, v_project.id, null, null,
      ('8a000000-0000-4000-a000-00000000000' || v_n)::uuid)->>'id', true);
  end loop;
end $$;
reset role;
update private.sales_cases set customer_snapshot = customer_snapshot || '{"full_name":"ชื่อคู่สมรส"}' where id = current_setting('test.c2')::uuid;
update private.sales_cases set status = 'contracted' where id = current_setting('test.c3')::uuid;
update private.sales_cases set status = 'cancelled' where id = current_setting('test.c4')::uuid;
create temp table before on commit drop as select id, version, customer_snapshot from private.sales_cases where lead_id = current_setting('test.lead')::uuid;

create function pg_temp.edit_lead(p_contact jsonb) returns void language sql as $$
  select from public.leads l, lateral public.walkin_update_lead(l.id, l.version, p_contact, l.survey) where l.id = current_setting('test.lead')::uuid
$$;
create function pg_temp.contact(p_n int) returns text language sql as $$
  select concat_ws('|', customer_snapshot->>'full_name', customer_snapshot->>'phone', version - (select b.version from before b where b.id = c.id))
  from private.sales_cases c where id = current_setting('test.c' || p_n)::uuid
$$;

-- An edit that leaves the name and phone alone does not touch any project.
select pg_temp.edit_lead('{"first_name":"คุณตัวอย่าง","phone":"0800000001","line_id":"sample"}');
do $$ begin
  assert pg_temp.contact(1) = 'คุณตัวอย่าง|0800000001|0', 'LINE-only edit changed project 1: ' || pg_temp.contact(1);
end $$;

select pg_temp.edit_lead('{"name_title":"นางสาว","first_name":"สมหญิง","last_name":"ทดสอบ (ตัวอย่าง)","phone":"0800000002"}');
do $$ begin
  assert pg_temp.contact(1) = 'นางสาว สมหญิง ทดสอบ (ตัวอย่าง)|0800000002|1', 'open project did not follow the lead: ' || pg_temp.contact(1);
  assert pg_temp.contact(2) = 'ชื่อคู่สมรส|0800000002|1', 'name set on the project was overwritten: ' || pg_temp.contact(2);
  assert pg_temp.contact(3) = 'คุณตัวอย่าง|0800000001|0', 'signed project changed: ' || pg_temp.contact(3);
  assert pg_temp.contact(4) = 'คุณตัวอย่าง|0800000001|0', 'cancelled project changed: ' || pg_temp.contact(4);
  assert (select customer_snapshot - 'full_name' - 'phone' = (select customer_snapshot - 'full_name' - 'phone' from before b where b.id = c.id)
    from private.sales_cases c where id = current_setting('test.c1')::uuid), 'another snapshot field changed';
  assert (select count(*) from private.sales_events where action = 'case.save' and case_id in (select id from before)) = 2, 'each changed project logs one event';
  assert public.sales_case_detail(current_setting('test.c1')::uuid)->>'customer_name' = 'นางสาว สมหญิง ทดสอบ (ตัวอย่าง)', 'project page read shows the old name';
  raise notice 'lead contact follow: ok';
end $$;
rollback;
