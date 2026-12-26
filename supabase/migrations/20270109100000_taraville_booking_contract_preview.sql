begin;
-- What the Taraville booking summary and reservation contract would say if they were issued now, so they can be read on the paper first (ADR 0096).
-- Additive and read-only: no existing function is replaced. Apply before the code. Rollback: drop public/private.sales_booking_contract_preview.
create function private.sales_booking_contract_preview(p_case_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v_case private.sales_cases; v_last private.sales_documents; v_issuer private.sales_issuers; v_current uuid; v_facts jsonb;
begin
  perform private.sales_require('financial.view',p_case_id);
  select * into v_case from private.sales_cases where id=p_case_id;
  if not found or v_case.brand<>'TARAVILLE' or v_case.status not in ('draft','reserved') then
    raise exception using errcode='22023',message='reservation_unavailable';
  end if;
  -- The part of a booking summary that is not typed on it, as sales_save_booking_summary stores it.
  select jsonb_build_object('development',d.name,'plot',u.code,'details',v_case.details,'house',case when m.id is not null then jsonb_build_object(
      'storeys',m.storeys,'bedrooms',m.bedrooms,'bathrooms',m.bathrooms,'usable_area_m2',m.usable_area_m2) end,
      'list_cents',v_case.list_price_cents::text,'promotion_cents',v_case.promotion_price_cents::text,'discount_cents',v_case.discount_cents::text,
      'total_cents',coalesce(v_case.net_price_cents,0)::text) into strict v_facts
    from private.sales_units u join private.sales_developments d on d.id=u.development_id left join private.sales_house_models m on m.id=u.house_model_id
    where u.id=v_case.unit_id;
  select * into v_last from private.sales_documents where case_id=p_case_id and kind='summary' and state='issued' order by revision desc limit 1;
  -- The contract copies the summary, so a new model or usable area needs a new summary too, as on the sale contract (ADR 0093).
  select id into v_current from private.sales_current_summary(p_case_id) where coalesce(payload->'details'->>'model','')=coalesce(v_case.details->>'model','')
    and coalesce(payload->'details'->>'usable_area','')=coalesce(v_case.details->>'usable_area','');
  select * into v_issuer from private.sales_issuers where brand='TARAVILLE';
  return jsonb_build_object('case_id',v_case.id,'document_date',(now() at time zone 'Asia/Bangkok')::date,'facts',v_facts,
    'summary',case when v_current is null then v_last.payload||v_facts else v_last.payload end,'summary_id',v_current,
    'needs',case when v_current is null then 'summary' end,'property',private.sales_property_facts(v_case.unit_id),'customer_snapshot',v_case.customer_snapshot,
    'issuer',jsonb_build_object('legal_name',coalesce(v_issuer.legal_name,''),'address',coalesce(v_issuer.address,''),
      'tax_id',coalesce(v_issuer.tax_id,''),'signer_name',coalesce(v_issuer.signer_name,'')));
end $$;
create function public.sales_booking_contract_preview(p_case_id uuid) returns jsonb
language sql security invoker set search_path='' as $$ select private.sales_booking_contract_preview(p_case_id) $$;
revoke all on function private.sales_booking_contract_preview(uuid),public.sales_booking_contract_preview(uuid) from public,anon,authenticated;
grant execute on function private.sales_booking_contract_preview(uuid),public.sales_booking_contract_preview(uuid) to authenticated;
notify pgrst, 'reload schema';
commit;
