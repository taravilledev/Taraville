begin;
-- ADR 0101: a Taraville sale contract is stored as it was printed, not as the settings read on the day its signed copy is recorded.
-- `sale` belongs to this sale, so a change after printing needs a new print. The rest is shared by every contract and stays as printed.
-- Null means nothing was printed; `at` is null for a contract printed before this migration.
alter table private.sales_cases add column printed_contract jsonb,
  add constraint sales_cases_printed_contract_check check (printed_contract is null or (brand='TARAVILLE' and jsonb_typeof(printed_contract)='object'));

/* The company as a document keeps it. */
create function private.sales_issuer_snapshot(p_issuer private.sales_issuers) returns jsonb
language sql immutable set search_path='' as $$
  select jsonb_build_object('legal_name',p_issuer.legal_name,'address',p_issuer.address,'tax_id',p_issuer.tax_id,
    'contact',p_issuer.contact,'signer_name',p_issuer.signer_name,'version',p_issuer.version,'brand',p_issuer.brand)
$$;

/* What the sale contract would print now. An empty value and a missing one print the same line, so they compare equal. */
create function private.sales_contract_to_print(p_case_id uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object(
    'sale',jsonb_build_object('summary_id',(select id from private.sales_current_summary(c.id)),'form',c.contract_form,
      'plot',f.facts-'location'-'land_price_per_wah_cents',
      'customer',(select jsonb_object_agg(k,coalesce(c.customer_snapshot->>k,'')) from unnest(array['full_name','phone','id_card_no','birth_date','address']) k),
      'customer_address',(select coalesce(jsonb_object_agg(a.key,a.value),'{}') from jsonb_each_text(c.customer_snapshot->'address_parts') a where a.value<>'')),
    'project',jsonb_build_object('location',f.facts->'location','land_price_per_wah_cents',f.facts->'land_price_per_wah_cents'),
    'contract_text',i.contract_text,'issuer',private.sales_issuer_snapshot(i),'seller_address',i.address_parts)
  from private.sales_cases c join private.sales_issuers i on i.brand=c.brand cross join lateral (select private.sales_property_facts(c.unit_id) facts) f
  where c.id=p_case_id
$$;
revoke all on function private.sales_issuer_snapshot(private.sales_issuers),private.sales_contract_to_print(uuid) from public,anon,authenticated;

-- Contracts that may already be on paper: today's text is the best record of them, and the screen asks staff to compare it.
update private.sales_cases c set printed_contract=private.sales_contract_to_print(c.id)||jsonb_build_object('at',null)
  where c.brand='TARAVILLE' and c.status='reserved' and c.contract_form is not null
    and exists(select 1 from private.sales_issuers where brand='TARAVILLE' and btrim(contract_text)<>'');

-- Keeps the contract as it goes to the printer. The rest is the 20270104100000 definition.
CREATE OR REPLACE FUNCTION private.sales_save_property_contract_form(p_case_id uuid, p_version bigint, p_unit_version bigint, p_input jsonb, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    or (p_input ? 'print' and jsonb_typeof(p_input->'print') is distinct from 'boolean')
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
  -- An app from before this migration cannot say whether it prints, so its save counts as a print.
  if coalesce((p_input->>'print')::boolean,true) then
    update private.sales_cases set printed_contract=private.sales_contract_to_print(p_case_id)||jsonb_build_object('at',now())
      where id=p_case_id and exists(select 1 from private.sales_issuers where brand='TARAVILLE' and btrim(contract_text)<>'');
  end if;
  return private.sales_remember('property.form',p_request_id,v_payload,v_result);
end $function$;

-- Also gives the contract as it was last printed. The rest is the 20270104100000 definition.
CREATE OR REPLACE FUNCTION private.sales_property_contract_preview(p_case_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    'contract_text',coalesce(v_issuer.contract_text,''),
    'printed',case when v_case.printed_contract is not null then jsonb_build_object('at',v_case.printed_contract->'at',
      'is_stale',v_case.printed_contract->'sale' is distinct from private.sales_contract_to_print(p_case_id)->'sale',
      'contract_text',v_case.printed_contract->'contract_text',
      'issuer',(v_case.printed_contract->'issuer')||jsonb_build_object('address_parts',v_case.printed_contract->'seller_address'),
      'property',(v_case.printed_contract#>'{sale,plot}')||(v_case.printed_contract->'project')) end);
end $function$;

-- Stores the printed contract. The rest is the 20270104100000 definition.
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
  v_print jsonb;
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
  v_print := v_case.printed_contract;
  if v_print is null or v_print->'sale' is distinct from private.sales_contract_to_print(p_case_id)->'sale' then
    raise exception using errcode='22023',message='contract_print_required';
  end if;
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
    'contract_text',v_print->'contract_text','total_cents',v_case.net_price_cents::text,'credit_cents',v_received::text,
    'schedule',v_rows,'unit_id',v_case.unit_id,'summary',v_summary.payload,
    'property',(v_print#>'{sale,plot}')||(v_print->'project'),'form',v_case.contract_form,
    'seller_address',v_print->'seller_address'),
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

-- The rest is the 20270110100000 definition.
CREATE OR REPLACE FUNCTION private.sales_new_document(p_case_id uuid, p_kind text, p_state text, p_payload jsonb, p_parent_id uuid DEFAULT NULL::uuid, p_evidence_path text DEFAULT NULL::text, p_document_date date DEFAULT NULL::date)
 RETURNS private.sales_documents
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_case private.sales_cases; v_issuer private.sales_issuers; v_doc private.sales_documents;
  v_revision integer; v_prefix text; v_number text; v_synthetic boolean; v_facts jsonb := '{}'; v_customer jsonb; v_tax_id text;
begin
  select * into v_case from private.sales_cases where id = p_case_id for update;
  if not found then raise exception using errcode='42501',message='case_unavailable'; end if;
  select * into v_issuer from private.sales_issuers where brand = v_case.brand;
  if not found then raise exception using errcode='22023',message='issuer_configuration_required'; end if;
  select privacy_mode = 'synthetic' into v_synthetic from public.leads where id = v_case.lead_id;
  select coalesce(max(revision),0) + 1 into v_revision from private.sales_documents where case_id = p_case_id and kind = p_kind;
  v_prefix := case p_kind when 'quotation' then 'Q' when 'contract' then 'C' when 'invoice' then 'I'
    when 'receipt' then 'R' when 'refund' then 'RF' when 'amendment' then 'A' when 'booking' then 'B'
    when 'summary' then 'SU' when 'settlement' then 'ST' when 'closeout' then 'CL' end;
  v_customer := v_case.customer_snapshot;
  -- ADR 0096: what a new paper prints that an older one does not is written on it, so older papers print as they did.
  if v_case.brand = 'BAAN_KUNAPAP' and p_kind in ('invoice','receipt') then
    v_facts := '{"building_type":"detached_house"}';
    select nullif(payload->'contract_paper'->>'employer_national_id','') into v_tax_id
      from private.sales_documents where case_id = p_case_id and kind = 'contract' and state = 'signed' order by revision desc limit 1;
    if v_tax_id is not null then v_customer := v_customer || jsonb_build_object('tax_id',v_tax_id); end if;
  elsif p_kind = 'amendment' and p_payload ? 'previous_schedule' then
    v_facts := '{"prints_schedule":true}';
  end if;
  if p_state <> 'draft' then v_number := private.sales_number(v_case.brand,v_prefix); end if;
  insert into private.sales_documents(case_id,kind,number,revision,state,document_date,parent_id,payload,customer_snapshot,issuer_snapshot,
    evidence_path,finalized_by,finalized_at,created_by)
  values(p_case_id,p_kind,v_number,v_revision,p_state,coalesce(p_document_date,(now() at time zone 'Asia/Bangkok')::date),p_parent_id,
    p_payload || v_facts || jsonb_build_object('is_synthetic',coalesce(v_synthetic,false) or v_issuer.is_synthetic),v_customer,
    -- A Taraville contract names the company as it was printed.
    case when p_kind='contract' and v_case.printed_contract is not null then v_case.printed_contract->'issuer'
      else private.sales_issuer_snapshot(v_issuer) end,p_evidence_path,
    case when p_state = 'draft' then null else auth.uid() end,case when p_state = 'draft' then null else now() end,auth.uid())
    returning * into v_doc;
  return v_doc;
end $function$;

notify pgrst, 'reload schema';
commit;
