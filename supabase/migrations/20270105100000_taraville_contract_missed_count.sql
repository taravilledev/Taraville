-- ADR 0093: the count of missed instalments in clause 5 is typed on each contract, so the form may carry `missed_count`.
-- The rest is the 20270104100000 definition; a form without the new field still saves.
create or replace function private.sales_save_property_contract_form(p_case_id uuid,p_version bigint,p_unit_version bigint,p_input jsonb,p_request_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_case private.sales_cases;
  v_unit private.sales_units;
  v_form jsonb := p_input->'form';
  v_plot jsonb := p_input->'plot';
  v_result jsonb;
  v_payload jsonb := jsonb_build_object('case',p_case_id,'version',p_version,'unit_version',p_unit_version,'input',p_input);
begin
  v_case := private.sales_lock_case(p_case_id,'financial.prepare');
  v_result := private.sales_replay('property.form',p_request_id,v_payload);
  if v_result is not null then return v_result; end if;
  if v_case.version is distinct from p_version then raise exception using errcode='PT409',message='stale_case'; end if;
  if v_case.brand<>'TARAVILLE' or v_case.status<>'reserved' then
    raise exception using errcode='22023',message='property_contract_unavailable';
  end if;
  if jsonb_typeof(p_input) is distinct from 'object' or not private.sales_text_fields(v_form,
      array['place','contract_date','object','house_count','missed_count','seller_card_kind','seller_card_no','seller_age','witness_1','witness_2','typist'])
    or not private.sales_text_fields(v_plot,array['deed_no','land_area','house_no','moo'],100)
    or not v_plot ?& array['deed_no','land_area','house_no','moo']
    or v_plot->>'land_area' !~ '^([0-9]{1,9}([.][0-9]{1,3})?)?$'
    or jsonb_typeof(p_input->'customer') is distinct from 'object'
    or coalesce(v_form->>'contract_date','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or not pg_input_is_valid(v_form->>'contract_date','date') then
    raise exception using errcode='22023',message='invalid_contract_form';
  end if;
  -- A year too far away is a typing mistake, such as a Buddhist-era year.
  if (v_form->>'contract_date')::date not between current_date-3650 and current_date+366 then
    raise exception using errcode='22023',message='invalid_contract_form';
  end if;
  select * into strict v_unit from private.sales_units where id=v_case.unit_id for update;
  if exists(select 1 from jsonb_each_text(v_plot) f where coalesce(v_unit.details->>f.key,'')<>f.value) then
    perform private.sales_require('catalog.manage');
    if v_unit.version is distinct from p_unit_version then raise exception using errcode='PT409',message='stale_unit'; end if;
    update private.sales_units set details=details||v_plot,version=version+1 where id=v_unit.id;
    insert into private.sales_events(case_id,actor_id,action,detail) values(p_case_id,auth.uid(),'unit.save',jsonb_build_object('id',v_unit.id));
  end if;
  -- The case's own save keeps every rule on names, ID card numbers and birth dates; it needs a request id of its own.
  v_result := private.sales_save_case(p_case_id,p_version,jsonb_build_object('list_price_cents',v_case.list_price_cents::text,
    'promotion_price_cents',v_case.promotion_price_cents::text,'discount_cents',v_case.discount_cents::text,'details',v_case.details,
    'customer_snapshot',jsonb_strip_nulls(v_case.customer_snapshot||(p_input->'customer'))),gen_random_uuid());
  update private.sales_cases set contract_form=v_form where id=p_case_id;
  return private.sales_remember('property.form',p_request_id,v_payload,v_result);
end $$;
