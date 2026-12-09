-- Run against the local database with synthetic fixtures. Every write is rolled back.
\set ON_ERROR_STOP on
begin;
do $$
declare
  v_actor uuid;
  v_lead public.leads;
  v_project public.projects;
  v_case uuid;
  v_other uuid;
  v_before jsonb;
  v_details jsonb;
  v_created jsonb;
  v_result jsonb;
  v_request uuid := gen_random_uuid();
  v_customer uuid := gen_random_uuid();
  v_first_project uuid := gen_random_uuid();
begin
  -- Own fixtures: a BKP Lead that already has one Project and one case.
  v_actor := gen_random_uuid();
  insert into auth.users(id) values (v_actor);
  insert into public.staff(id, full_name, role, is_active) values (v_actor, 'Fixture executive', 'executive', true)
    on conflict (id) do update set full_name = excluded.full_name, role = excluded.role, is_active = excluded.is_active;
  insert into public.leads(id, brand, first_name, last_name, phone, owner_id, created_by, create_request_id, create_payload_hash, privacy_mode)
  values (gen_random_uuid(), 'BAAN_KUNAPAP', 'Fixture', 'Brief', '0000000000', v_actor, v_actor, gen_random_uuid(), repeat('0',64), 'synthetic')
  returning * into v_lead;
  insert into public.projects(id, code, brand, lead_id, created_by, create_request_id)
  values (v_first_project, 'BRIEF-' || v_lead.id, 'BAAN_KUNAPAP', v_lead.id, v_actor, gen_random_uuid());
  insert into private.sales_customers(id, brand, full_name, created_by) values (v_customer, 'BAAN_KUNAPAP', 'Fixture Brief', v_actor);
  insert into private.sales_cases(code, brand, lead_id, project_id, customer_id, responsible_id, customer_snapshot, created_by)
  values ('BRIEF-' || v_lead.id, 'BAAN_KUNAPAP', v_lead.id, v_first_project, v_customer, v_actor, '{}', v_actor)
  returning id, house_brief into v_other, v_before;
  select * into strict v_lead from public.leads where id = v_lead.id;

  if has_function_privilege('anon','public.sales_save_house_brief(uuid,bigint,jsonb,uuid,uuid)','EXECUTE') then
    raise exception 'Anonymous callers can execute the save endpoint';
  end if;
  perform set_config('request.jwt.claim.sub',v_actor::text,true);
  update public.leads set survey = survey || '{"house_type":"บ้านเดี่ยว 2 ชั้น","layout":["2 ห้องนอน","3 ห้องน้ำ"],"budget_range":"2-3 ล้านบาท","payment_method":"เงินสด"}'
    where id = v_lead.id;
  select * into v_project from public.walkin_open_project(v_lead.id,v_lead.version,gen_random_uuid());
  v_created := public.sales_create_case(v_lead.id,v_project.id,null,null,gen_random_uuid());
  v_case := (v_created->>'id')::uuid;
  if (public.sales_case_detail(v_case)->'house_brief') is distinct from
    '{"model":"บ้านเดี่ยว 2 ชั้น","stories":"2","bedrooms":"2","bathrooms":"3","layout":"2 ห้องนอน · 3 ห้องน้ำ","budget":"2-3 ล้านบาท","payment_method":"เงินสด"}'::jsonb then
    raise exception 'BKP case did not seed the expected Lead preferences';
  end if;
  select details into strict v_details from private.sales_cases where id = v_case;
  v_result := public.sales_save_house_brief(v_case,1,'{"model":"แบบทดสอบ","usable_area":"175.5","roof":"ทรงจั่ว"}',null,v_request);
  if (public.sales_case_detail(v_case)->'house_brief'->>'usable_area') is distinct from '175.5'
    or (select house_brief from private.sales_cases where id = v_other) is distinct from v_before
    or (select details from private.sales_cases where id = v_case) is distinct from v_details
    or (select survey->>'house_type' from public.leads where id = v_lead.id) is distinct from 'บ้านเดี่ยว 2 ชั้น' then
    raise exception 'Saving the brief changed a different record or did not persist the edit';
  end if;
  if public.sales_save_house_brief(v_case,1,'{"model":"แบบทดสอบ","usable_area":"175.5","roof":"ทรงจั่ว"}',null,v_request) is distinct from v_result then
    raise exception 'A retry did not replay the first result';
  end if;
  begin
    perform public.sales_save_house_brief(v_case,1,'{"usable_area":"200"}',null,gen_random_uuid());
    raise exception 'Stale write was accepted';
  exception when sqlstate 'PT409' then null;
  end;
  begin
    perform public.sales_save_house_brief(v_case,2,'{"net_price_cents":"1"}',null,gen_random_uuid());
    raise exception 'Unknown key was accepted';
  exception when sqlstate '22023' then null;
  end;
  raise notice 'PASS: Lead seeding, project isolation, separate case details, replay, stale write and input guards';
end $$;
rollback;
