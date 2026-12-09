-- ADR 0082 / #132: a BKP case's house brief may reference the House Model it is based on.
-- sales_save_house_brief gains p_house_model_id (no default, so no caller can unlink by leaving it out; null unlinks).
-- house_brief.model stays free text and is not touched. Only a BAAN_KUNAPAP model is accepted; a new link needs an active
-- model, the current link is kept even after the model was set inactive. A non-BKP case is already rejected by invalid_house_brief_case.
-- sales_case_detail returns house_model_id and house_model_options (BKP models that are active or currently linked) to viewers with financial.view.
-- No backfill: existing cases keep their text; sales picks a model on the next edit.
-- Latest bodies replaced: sales_save_house_brief 20261106070944 (dropped first: new signature), sales_case_detail 20261207110000.
-- Not applied to any remote project.
-- Rollback: restore sales_case_detail from 20261207110000; drop both sales_save_house_brief(uuid,bigint,jsonb,uuid,uuid) and recreate
--   them from 20261106070944 with their grants; then drop column private.sales_cases.house_model_id (drops its check and index).
begin;

alter table private.sales_cases add column house_model_id uuid references private.sales_house_models(id),
  add constraint sales_cases_house_model_brand check (house_model_id is null or brand = 'BAAN_KUNAPAP');
create index sales_cases_house_model_idx on private.sales_cases(house_model_id) where house_model_id is not null;

drop function public.sales_save_house_brief(uuid,bigint,jsonb,uuid);
drop function private.sales_save_house_brief(uuid,bigint,jsonb,uuid);

create function private.sales_save_house_brief(p_case_id uuid, p_version bigint, p_brief jsonb, p_house_model_id uuid, p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_case private.sales_cases;
  v_result jsonb;
  v_model private.sales_house_models;
  v_payload jsonb := jsonb_build_object('case',p_case_id,'version',p_version,'brief',p_brief,'model',p_house_model_id);
begin
  v_case := private.sales_lock_case(p_case_id,'financial.prepare');
  v_result := private.sales_replay('house_brief.save',p_request_id,v_payload);
  if v_result is not null then return v_result; end if;
  if v_case.version is distinct from p_version then
    raise exception using errcode='PT409',message='stale_case';
  end if;
  if v_case.brand <> 'BAAN_KUNAPAP' or v_case.status = 'cancelled' then
    raise exception using errcode='22023',message='invalid_house_brief_case';
  end if;
  if jsonb_typeof(p_brief) is distinct from 'object' or octet_length(p_brief::text) > 12000 then
    raise exception using errcode='22023',message='invalid_house_brief';
  end if;
  if exists(select 1 from jsonb_each(p_brief) field where
    field.key not in ('model','stories','bedrooms','living_rooms','bathrooms','kitchens','roof','usable_area','budget','payment_method','layout')
    or jsonb_typeof(field.value) <> 'string'
    or length(field.value #>> '{}') > case when field.key = 'layout' then 1000 else 200 end
    or (field.key in ('stories','bedrooms','living_rooms','bathrooms','kitchens') and field.value #>> '{}' !~ '^[0-9]{0,3}$')
    or (field.key = 'usable_area' and field.value #>> '{}' !~ '^([0-9]{1,9}(\.[0-9]{1,3})?)?$')
    or (field.key = 'payment_method' and field.value #>> '{}' not in ('','เงินสด','สินเชื่อธนาคาร'))
  ) then raise exception using errcode='22023',message='invalid_house_brief'; end if;
  if p_house_model_id is not null then
    select * into v_model from private.sales_house_models where id = p_house_model_id;
    if not found or v_model.brand <> 'BAAN_KUNAPAP' or (not v_model.is_active and p_house_model_id is distinct from v_case.house_model_id) then
      raise exception using errcode='22023',message='house_brief_model_invalid';
    end if;
  end if;
  update private.sales_cases set house_brief = p_brief, house_model_id = p_house_model_id where id = p_case_id;
  v_result := private.sales_touch_case(p_case_id,'house_brief.save');
  return private.sales_remember('house_brief.save',p_request_id,v_payload,v_result);
end $$;

create function public.sales_save_house_brief(p_case_id uuid, p_version bigint, p_brief jsonb, p_house_model_id uuid, p_request_id uuid)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.sales_save_house_brief(p_case_id,p_version,p_brief,p_house_model_id,p_request_id)
$$;

revoke all on function private.sales_save_house_brief(uuid,bigint,jsonb,uuid,uuid), public.sales_save_house_brief(uuid,bigint,jsonb,uuid,uuid)
  from public, anon, authenticated;
grant execute on function private.sales_save_house_brief(uuid,bigint,jsonb,uuid,uuid),
  public.sales_save_house_brief(uuid,bigint,jsonb,uuid,uuid) to authenticated;

-- Change from 20261207110000: the finance branch also returns house_model_id and, for BKP cases, house_model_options.
create or replace function private.sales_case_detail(p_case_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_case private.sales_cases; v_result jsonb; v_finance boolean; v_permissions jsonb; v_actor public.staff := private.sales_actor();
begin
  v_finance := private.sales_allowed('financial.view',p_case_id);
  if not (v_finance or private.sales_allowed('case.view',p_case_id)) then raise exception using errcode='42501',message='sales_permission_denied'; end if;
  select * into v_case from private.sales_cases where id = p_case_id;
  if not found then raise exception using errcode='42501',message='case_unavailable'; end if;
  select jsonb_object_agg(x,private.sales_allowed(x,p_case_id)) into v_permissions from unnest(array[
    'case.edit','financial.prepare','financial.confirm','receipt.issue','receipt.cancel','refund.request','refund.approve',
    'refund.pay','contract.sign','contract.amend','contract.cancel','billing.issue','acceptance.record']) x;
  v_result := jsonb_build_object('id',v_case.id,'code',v_case.code,'brand',v_case.brand,'lead_id',v_case.lead_id,
    'project_id',v_case.project_id,'unit_id',v_case.unit_id,'customer_id',v_case.customer_id,'responsible_id',v_case.responsible_id,
    'responsible_name',(select full_name from public.staff where id = v_case.responsible_id),
    'lead_owner_name',(select s.full_name from public.leads l join public.staff s on s.id = l.owner_id where l.id = v_case.lead_id),
    'status',v_case.status,'version',v_case.version,'transfer_date',v_case.transfer_date,'handover_date',v_case.handover_date,
    'can_complete',v_actor.role = 'executive','customer_name',v_case.customer_snapshot->>'full_name',
    'can_finance',v_finance,'can_edit',private.sales_allowed('case.edit',p_case_id),'can_assign',v_actor.role = 'executive','permissions',v_permissions);
  if v_finance then
    v_result := v_result || jsonb_build_object('customer_snapshot',v_case.customer_snapshot,'details',v_case.details,'house_brief',v_case.house_brief,
      'house_model_id',v_case.house_model_id,
      'list_price_cents',v_case.list_price_cents::text,'promotion_price_cents',v_case.promotion_price_cents::text,
      'discount_cents',v_case.discount_cents::text,'net_price_cents',v_case.net_price_cents::text,
      'unit_label',(select d.name || ' · ' || u.code from private.sales_units u join private.sales_developments d on d.id = u.development_id where u.id = v_case.unit_id));
    if v_case.brand = 'BAAN_KUNAPAP' then
      v_result := v_result || jsonb_build_object('house_model_options',(select coalesce(jsonb_agg(jsonb_build_object('id',m.id,'code',m.code,
        'name',m.name,'storeys',m.storeys,'bedrooms',m.bedrooms,'bathrooms',m.bathrooms,'usable_area_m2',m.usable_area_m2::text,'is_active',m.is_active)
        order by m.code),'[]') from private.sales_house_models m where m.brand = 'BAAN_KUNAPAP' and (m.is_active or m.id = v_case.house_model_id)));
    end if;
  end if;
  return v_result;
end $$;

commit;
