begin;
-- The Taraville sale contract is filled in on the paper itself (ADR 0093). Each value keeps one home: the buyer on the case, the deed and
-- house on the plot, and what belongs only to this contract in contract_form. Null means the paper has not been filled in yet.
alter table private.sales_cases add column contract_form jsonb,
  add constraint sales_cases_contract_form_check check (contract_form is null or (brand='TARAVILLE' and jsonb_typeof(contract_form)='object'));
-- The company form splits the seller's address; while it is empty the one-line address prints.
alter table private.sales_issuers add column address_parts jsonb not null default '{}'
  constraint sales_issuers_address_parts_check check (jsonb_typeof(address_parts)='object');

/* True when the value is an object of short texts under the allowed keys only. */
create function private.sales_text_fields(p_value jsonb,p_keys text[],p_length integer default 200) returns boolean
language sql immutable set search_path='' as $$
  select case when jsonb_typeof(p_value) is distinct from 'object' then false else not exists(select 1 from jsonb_each(p_value) f
    where f.key<>all(p_keys) or jsonb_typeof(f.value)<>'string' or length(f.value #>> '{}')>p_length) end
$$;
revoke all on function private.sales_text_fields(jsonb,text[],integer) from public,anon,authenticated;

-- Adds the split address; a caller that does not send it keeps the saved one. The rest is the 20261223100000 definition.
CREATE OR REPLACE FUNCTION private.sales_save_issuer(p_brand text, p_version bigint, p_input jsonb, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_actor public.staff := private.sales_actor(); v_row private.sales_issuers;
  v_payload jsonb := jsonb_build_object('brand',p_brand,'version',p_version,'input',p_input); v_result jsonb;
begin
  if v_actor.role <> 'executive' then raise exception using errcode='42501',message='executive_required'; end if;
  v_result := private.sales_replay('issuer.save',p_request_id,v_payload);
  if v_result is not null then return v_result; end if;
  if p_brand is null or p_brand not in ('BAAN_KUNAPAP','TARAVILLE') or p_input is null
    or jsonb_typeof(p_input) <> 'object' or exists(select 1 from jsonb_object_keys(p_input) k
      where k not in ('legal_name','address','tax_id','contact','contract_text','is_synthetic','contract_text_approved','signer_name','address_parts'))
    or length(coalesce(p_input->>'signer_name','')) > 200
    or (p_input ? 'address_parts' and not private.sales_text_fields(p_input->'address_parts',
      array['house_no','moo','soi','road','subdistrict','district','province']))
    or (p_input ? 'is_synthetic' and jsonb_typeof(p_input->'is_synthetic') is distinct from 'boolean')
    or (p_input ? 'contract_text_approved' and jsonb_typeof(p_input->'contract_text_approved') is distinct from 'boolean')
    or (p_input->'contract_text_approved' = 'true'::jsonb and length(btrim(coalesce(p_input->>'contract_text',''))) = 0) then
    raise exception using errcode='22023',message='invalid_issuer';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('sales.issuer.' || p_brand,0));
  select * into v_row from private.sales_issuers where brand=p_brand for update;
  if p_version is distinct from coalesce(v_row.version,0) then raise exception using errcode='PT409',message='stale_issuer'; end if;
  insert into private.sales_issuers(brand,legal_name,address,tax_id,contact,contract_text,is_synthetic,contract_text_approved,signer_name,address_parts,updated_by)
  values(p_brand,btrim(p_input->>'legal_name'),btrim(p_input->>'address'),coalesce(p_input->>'tax_id',''),
    coalesce(p_input->>'contact',''),coalesce(p_input->>'contract_text',''),false,coalesce((p_input->>'contract_text_approved')::boolean,false),
    btrim(coalesce(p_input->>'signer_name','')),coalesce(p_input->'address_parts','{}'::jsonb),v_actor.id)
  on conflict(brand) do update set legal_name=excluded.legal_name,address=excluded.address,tax_id=excluded.tax_id,
    contact=excluded.contact,contract_text=excluded.contract_text,contract_text_approved=excluded.contract_text_approved,
    signer_name=excluded.signer_name,
    address_parts=case when p_input ? 'address_parts' then excluded.address_parts else private.sales_issuers.address_parts end,
    version=private.sales_issuers.version+1,updated_by=v_actor.id,updated_at=now() returning * into v_row;
  insert into private.sales_events(actor_id,action,detail) values(v_actor.id,'issuer.save',jsonb_build_object('brand',p_brand,'version',v_row.version));
  return private.sales_remember('issuer.save',p_request_id,v_payload,jsonb_build_object('version',v_row.version));
end $function$;

-- Saves the three homes of the paper in one transaction, so a refused plot edit cannot leave half a contract saved.
create function private.sales_save_property_contract_form(p_case_id uuid,p_version bigint,p_unit_version bigint,p_input jsonb,p_request_id uuid)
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
      array['place','contract_date','object','house_count','seller_card_kind','seller_card_no','seller_age','witness_1','witness_2','typist'])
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
create function public.sales_save_property_contract_form(p_case_id uuid,p_version bigint,p_unit_version bigint,p_input jsonb,p_request_id uuid)
returns jsonb language sql security invoker set search_path='' as $$
  select private.sales_save_property_contract_form(p_case_id,p_version,p_unit_version,p_input,p_request_id)
$$;
revoke all on function private.sales_save_property_contract_form(uuid,bigint,bigint,jsonb,uuid),
  public.sales_save_property_contract_form(uuid,bigint,bigint,jsonb,uuid) from public,anon,authenticated;
grant execute on function private.sales_save_property_contract_form(uuid,bigint,bigint,jsonb,uuid),
  public.sales_save_property_contract_form(uuid,bigint,bigint,jsonb,uuid) to authenticated;

-- What the contract says now. When the price, plot, project or house changed after the last booking summary, it shows the new facts and
-- `needs` names what must be redone before printing: the summary, then the reservation contract, then the booking money.
create or replace function private.sales_property_contract_preview(p_case_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_case private.sales_cases; v_last private.sales_documents; v_issuer private.sales_issuers; v_unit private.sales_units;
  v_summary jsonb; v_current uuid; v_needs text;
begin
  perform private.sales_require('financial.view',p_case_id);
  select * into v_case from private.sales_cases where id=p_case_id;
  if not found or v_case.brand<>'TARAVILLE' or v_case.status<>'reserved' then
    raise exception using errcode='22023',message='property_contract_unavailable';
  end if;
  select * into v_last from private.sales_documents where case_id=p_case_id and kind='summary' and state='issued' order by revision desc limit 1;
  if not found then raise exception using errcode='22023',message='current_summary_required'; end if;
  select * into strict v_unit from private.sales_units where id=v_case.unit_id;
  v_summary := v_last.payload;
  select id into v_current from private.sales_current_summary(p_case_id);
  if v_current is null or coalesce(v_summary->'details'->>'model','')<>coalesce(v_case.details->>'model','')
    or coalesce(v_summary->'details'->>'usable_area','')<>coalesce(v_case.details->>'usable_area','') then
    v_needs := 'summary';
    v_summary := v_summary||jsonb_build_object('details',v_case.details,'plot',v_unit.code,
      'development',(select name from private.sales_developments where id=v_unit.development_id),
      'house',(select jsonb_build_object('storeys',m.storeys,'bedrooms',m.bedrooms,'bathrooms',m.bathrooms,'usable_area_m2',m.usable_area_m2)
        from private.sales_house_models m where m.id=v_unit.house_model_id),
      'total_cents',v_case.net_price_cents::text,
      'balance_cents',greatest(v_case.net_price_cents-coalesce((v_summary->>'booking_cents')::bigint,0)
        -coalesce((v_summary->>'contract_cents')::bigint,0)-coalesce((v_summary->>'down_cents')::bigint,0),0)::text);
  elsif not exists(select 1 from private.sales_current_booking(p_case_id)) then v_needs := 'booking';
  elsif private.sales_booking_received(p_case_id)<coalesce((v_summary->>'booking_cents')::bigint,0) then v_needs := 'money';
  end if;
  select * into v_issuer from private.sales_issuers where brand='TARAVILLE';
  return jsonb_build_object('case_id',v_case.id,'document_date',(now() at time zone 'Asia/Bangkok')::date,'summary',v_summary,
    'summary_id',v_current,'needs',v_needs,'form',v_case.contract_form,
    'unit',jsonb_build_object('id',v_unit.id,'version',v_unit.version,'can_edit',private.sales_allowed('catalog.manage')),
    'property',private.sales_property_facts(v_case.unit_id),'customer_snapshot',v_case.customer_snapshot,
    'issuer',jsonb_build_object('legal_name',coalesce(v_issuer.legal_name,''),'address',coalesce(v_issuer.address,''),
      'tax_id',coalesce(v_issuer.tax_id,''),'signer_name',coalesce(v_issuer.signer_name,''),'contact',coalesce(v_issuer.contact,''),
      'address_parts',coalesce(v_issuer.address_parts,'{}'::jsonb)),
    'contract_text',coalesce(v_issuer.contract_text,''));
end $$;

-- Stores the filled paper with the contract, dated as printed. The rest is the 20261224100000 definition.
CREATE OR REPLACE FUNCTION private.sales_sign_property_contract(p_case_id uuid, p_version bigint, p_summary_id uuid, p_down_count integer, p_evidence_path text, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_case private.sales_cases;
  v_summary private.sales_documents;
  v_doc private.sales_documents;
  v_template text;
  v_booked bigint;
  v_received numeric;
  v_down bigint;
  v_each bigint;
  v_rows jsonb;
  v_result jsonb;
  v_payload jsonb := jsonb_build_object('case',p_case_id,'version',p_version,'summary',p_summary_id,'count',p_down_count,'evidence',p_evidence_path);
begin
  v_case := private.sales_lock_case(p_case_id,'contract.sign');
  v_result := private.sales_replay('property.sign',p_request_id,v_payload);
  if v_result is not null then return v_result; end if;
  if v_case.version is distinct from p_version then raise exception using errcode='PT409',message='stale_case'; end if;
  if v_case.brand<>'TARAVILLE' or v_case.status<>'reserved' or p_down_count is null or p_down_count not between 0 and 98
    or not exists(select 1 from private.sales_reservations where case_id=p_case_id and unit_id=v_case.unit_id and released_at is null) then
    raise exception using errcode='22023',message='property_contract_unavailable';
  end if;
  select * into v_summary from private.sales_current_summary(p_case_id) where id=p_summary_id;
  if not found then raise exception using errcode='22023',message='current_summary_required'; end if;
  if not exists(select 1 from private.sales_current_booking(p_case_id)) then
    raise exception using errcode='22023',message='current_booking_contract_required';
  end if;
  select contract_text into v_template from private.sales_issuers where brand='TARAVILLE' for share;
  if length(btrim(coalesce(v_template,'')))=0 then raise exception using errcode='22023',message='approved_contract_text_required'; end if;
  perform private.sales_check_evidence(p_case_id,p_evidence_path,'agreement');
  v_booked := coalesce((v_summary.payload->>'booking_cents')::bigint,0);
  v_down := coalesce((v_summary.payload->>'down_cents')::bigint,0);
  if (v_down=0) is distinct from (p_down_count=0) or (p_down_count>0 and v_down<p_down_count) then
    raise exception using errcode='22023',message='invalid_downpayment_count';
  end if;
  if exists(select 1 from private.sales_refund_requests r join private.sales_payments p on p.id=r.root_payment_id
    where r.case_id=p_case_id and p.kind='booking' and r.state in ('pending','approved')) then
    raise exception using errcode='22023',message='resolve_pending_booking_refund';
  end if;
  if (v_case.contract_form->>'contract_date')::date > (now() at time zone 'Asia/Bangkok')::date then
    raise exception using errcode='22023',message='contract_date_in_future';
  end if;
  v_received := private.sales_booking_received(p_case_id);
  if v_received<0 or v_received>v_booked then raise exception using errcode='22023',message='booking_credit_exceeds_agreement'; end if;
  if v_booked<=0 or v_received<v_booked then raise exception using errcode='22023',message='full_booking_money_required'; end if;
  v_each := case when p_down_count>0 then v_down/p_down_count else 0 end;
  select jsonb_agg(jsonb_build_object('position',position,'label',label,'gross_cents',gross::text,'credit_cents',credit::text,
    'net_cents',(gross-credit)::text,'progress_percent',null,'needs_acceptance',false) order by position)
    into v_rows from (
      select 0 position,'เงินจอง' label,v_booked gross,v_received::bigint credit
      union all select 1,'วันทำสัญญา',coalesce((v_summary.payload->>'contract_cents')::bigint,0),0
      union all select n+1,'เงินดาวน์งวด '||n,v_each+case when n=p_down_count then v_down-v_each*p_down_count else 0 end,0
        from generate_series(1,p_down_count) n
      union all select p_down_count+2,'ยอดคงเหลือ',(v_summary.payload->>'balance_cents')::bigint,0
    ) schedule;
  v_doc := private.sales_new_document(p_case_id,'contract','signed',jsonb_build_object(
    'description','โครงการ '||(v_summary.payload->>'development')||' · แปลง '||(v_summary.payload->>'plot'),
    'contract_text',v_template,'total_cents',v_case.net_price_cents::text,'credit_cents',v_received::text,
    'schedule',v_rows,'unit_id',v_case.unit_id,'summary',v_summary.payload,
    'property',private.sales_property_facts(v_case.unit_id),'form',v_case.contract_form,
    'seller_address',(select address_parts from private.sales_issuers where brand='TARAVILLE')),
    p_summary_id,p_evidence_path,(v_case.contract_form->>'contract_date')::date);
  insert into private.sales_instalments(case_id,contract_id,position,label,gross_cents,credit_cents,needs_acceptance)
    select p_case_id,v_doc.id,(row->>'position')::integer,row->>'label',(row->>'gross_cents')::bigint,(row->>'credit_cents')::bigint,false
    from jsonb_array_elements(v_rows) row;
  perform private.sales_apply_credits(p_case_id,v_doc.id);
  update private.sales_cases set status='contracted' where id=p_case_id;
  update private.sales_payment_requests set state='rejected',version=version+1 where case_id=p_case_id and kind='booking' and state='pending';
  v_result := private.sales_touch_case(p_case_id,'property.sign',jsonb_build_object('document_id',v_doc.id))
    || jsonb_build_object('document_id',v_doc.id);
  return private.sales_remember('property.sign',p_request_id,v_payload,v_result);
end $function$;

-- Adds the last summary, current or not, so a new one starts from what was agreed. The rest is the 20261225100000 definition.
CREATE OR REPLACE FUNCTION private.sales_reservation_detail(p_case_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_case private.sales_cases; v_options jsonb := '[]';
begin
  perform private.sales_require('financial.view',p_case_id);
  select * into v_case from private.sales_cases where id=p_case_id and brand='TARAVILLE';
  if not found then return null; end if;
  if (v_case.status='reserved' and private.sales_allowed('financial.prepare',p_case_id))
    or (v_case.status='contracted' and private.sales_allowed('contract.amend',p_case_id)) then
    select coalesce(jsonb_agg(jsonb_build_object('id',u.id,'label',d.name || ' · ' || u.code) order by d.name,u.code,u.id),'[]')
      into v_options from private.sales_units u join private.sales_developments d on d.id=u.development_id
      where u.is_active and d.is_active and not exists(select 1 from private.sales_reservations r where r.unit_id=u.id and r.released_at is null);
  end if;
  return jsonb_build_object('active',exists(select 1 from private.sales_reservations where case_id=p_case_id and released_at is null),
    'options',v_options,
    'summary',(select jsonb_build_object('id',s.id,'number',s.number,'development',s.payload->>'development','plot',s.payload->>'plot',
      'total_cents',s.payload->>'total_cents','booking_cents',s.payload->>'booking_cents',
      'down_count',s.payload->'down_count',
      'contract_cents',s.payload->>'contract_cents','contract_date',s.payload->>'contract_date') from private.sales_current_summary(p_case_id) s),
    'last_summary',(select s.payload from private.sales_documents s where s.case_id=p_case_id and s.kind='summary' and s.state='issued'
      order by s.revision desc limit 1),
    'booking_contract_id',(select b.id from private.sales_current_booking(p_case_id) b),
    'booking_invoice',(select jsonb_build_object('document_id',b.document_id,'number',b.number,'due_date',b.due_date,
      'outstanding_cents',b.outstanding_cents::text,'can_cancel',private.sales_can_cancel_invoice(b.document_id)) from private.sales_booking_invoice(p_case_id) b),
    'booking_received_cents',private.sales_booking_received(p_case_id)::text,
    'is_finished',(select is_finished from private.sales_units where id=v_case.unit_id),
    'is_taken',exists(select 1 from private.sales_reservations where unit_id=v_case.unit_id and case_id<>p_case_id and released_at is null));
end $function$;

notify pgrst, 'reload schema';

commit;
