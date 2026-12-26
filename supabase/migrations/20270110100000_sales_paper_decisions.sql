-- The owner's answers of 2026-12-25 to ADR 0096 decisions 9 to 12, and three gaps found while building the correction pages.
-- Apply before the code that uses it. Nothing here changes a row that already exists.
begin;

-- 1. What a quotation or a contract draft says about the customer goes back to the customer's record (decision 10, changes ADR 0040).
-- A place left blank on the paper erases nothing, and neither does one that only repeats the paper it replaces (p_before): the record may have been corrected since.
-- A page that starts with those corrections says so with 'follows_customer', and then every word on it is meant. Code before this release never sends it.
create function private.sales_record_customer(p_case_id uuid, p_typed jsonb, p_before jsonb)
returns void language sql security definer set search_path = '' as $$
  update private.sales_cases set customer_snapshot = customer_snapshot || coalesce((select jsonb_object_agg(key,btrim(value)) from jsonb_each_text(p_typed)
    where btrim(value)<>'' and btrim(value) is distinct from btrim(p_before->>key)),'{}'::jsonb) where id = p_case_id;
$$;
revoke all on function private.sales_record_customer(uuid,jsonb,jsonb) from public, anon, authenticated;

create or replace function private.sales_issue_quotation(p_case_id uuid, p_version bigint, p_input jsonb, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_case private.sales_cases; v_doc private.sales_documents; v_result jsonb; v_house jsonb := p_input->'house';
  v_paper jsonb; v_date date; v_total bigint; v_price_set boolean; v_payload jsonb := jsonb_build_object('case',p_case_id,'version',p_version,'input',p_input);
begin
  v_case := private.sales_lock_case(p_case_id,'financial.prepare');
  v_result := private.sales_replay('quotation.issue',p_request_id,v_payload); if v_result is not null then return v_result; end if;
  if v_case.version is distinct from p_version then raise exception using errcode='PT409',message='stale_case'; end if;
  if v_case.brand<>'BAAN_KUNAPAP' or v_case.status not in ('draft','reserved')
    or exists(select 1 from private.sales_documents where case_id=p_case_id and kind='contract' and state in ('awaiting_signature','signed')) then
    raise exception using errcode='22023',message='quotation_unavailable'; end if;
  if jsonb_typeof(p_input) is distinct from 'object' or octet_length(p_input::text)>120000
    or not p_input ?& array['house','total_cents','spec_rows','exclusions']
    or exists(select 1 from jsonb_object_keys(p_input) k where k not in ('house','total_cents','spec_rows','exclusions','description','paper','follows_customer'))
    or jsonb_typeof(v_house) is distinct from 'object'
    or jsonb_typeof(p_input->'spec_rows') is distinct from 'array'
    or jsonb_typeof(p_input->'exclusions') is distinct from 'array' then
    raise exception using errcode='22023',message='invalid_quotation'; end if;
  if not v_house ?& array['model','stories','bedrooms','kitchens','bathrooms','usable_area']
    or exists(select 1 from jsonb_each(v_house) f where f.key not in ('model','stories','bedrooms','kitchens','bathrooms','usable_area') or jsonb_typeof(f.value)<>'string')
    or length(btrim(coalesce(v_house->>'model',''))) not between 1 and 200
    or coalesce(v_house->>'stories','') !~ '^[1-9][0-9]{0,2}$'
    or coalesce(v_house->>'bedrooms','') !~ '^[0-9]{1,3}$'
    or coalesce(v_house->>'kitchens','') !~ '^[0-9]{1,3}$'
    or coalesce(v_house->>'bathrooms','') !~ '^[0-9]{1,3}$'
    or coalesce(v_house->>'usable_area','') !~ '^[0-9]{1,9}(\.[0-9]{1,3})?$' then
    raise exception using errcode='22023',message='invalid_quotation_house'; end if;
  if (v_house->>'usable_area')::numeric<=0 then raise exception using errcode='22023',message='invalid_quotation_house'; end if;
  if jsonb_array_length(p_input->'spec_rows')>50 or jsonb_array_length(p_input->'exclusions')>50
    or exists(select 1 from jsonb_array_elements(p_input->'spec_rows') r where jsonb_typeof(r) is distinct from 'object'
      or not r ?& array['item','detail','note'] or exists(select 1 from jsonb_each(r) f where f.key not in ('item','detail','note') or jsonb_typeof(f.value)<>'string')
      or length(btrim(coalesce(r->>'item',''))) not between 1 and 200 or length(coalesce(r->>'detail',''))>3000 or length(coalesce(r->>'note',''))>1000)
    or exists(select 1 from jsonb_array_elements(p_input->'exclusions') x where jsonb_typeof(x)<>'string' or length(btrim(x #>> '{}')) not between 1 and 2000)
    or (p_input ? 'description' and (jsonb_typeof(p_input->'description') is distinct from 'string' or length(p_input->>'description')>10000)) then
    raise exception using errcode='22023',message='invalid_quotation_scope'; end if;
  if p_input ? 'paper' then
    v_paper := p_input->'paper';
    if jsonb_typeof(v_paper) is distinct from 'object' then
      raise exception using errcode='22023',message='invalid_quotation_paper'; end if;
    if not v_paper ?& array['schema_version','customer_name','customer_phone','customer_address','site_address',
      'salesperson','manager','work_type','document_date','footnote']
      or exists(select 1 from jsonb_each(v_paper) f where
        f.key not in ('schema_version','customer_name','customer_phone','customer_address','site_address',
          'salesperson','manager','work_type','document_date','footnote')
        or (f.key<>'schema_version' and jsonb_typeof(f.value) is distinct from 'string'))
      or v_paper->'schema_version' is distinct from '1'::jsonb then
      raise exception using errcode='22023',message='invalid_quotation_paper'; end if;
    select jsonb_object_agg(f.key,case when f.key='schema_version' then f.value
      else to_jsonb(btrim(f.value #>> '{}',E' \t\n\r')) end) into v_paper from jsonb_each(v_paper) f;
    if length(v_paper->>'customer_name') not between 1 and 200
      or length(v_paper->>'customer_phone')>80 or length(v_paper->>'customer_address')>2000
      or length(v_paper->>'site_address')>2000 or length(v_paper->>'salesperson')>200
      or length(v_paper->>'manager')>200 or length(v_paper->>'footnote')>3000
      or v_paper->>'work_type' not in ('','รับสร้างบ้าน','ต่อเติม','ปรับปรุง','อื่นๆ')
      or v_paper->>'document_date' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
      raise exception using errcode='22023',message='invalid_quotation_paper'; end if;
    begin
      v_date := (v_paper->>'document_date')::date;
    exception when datetime_field_overflow or invalid_datetime_format then
      raise exception using errcode='22023',message='invalid_quotation_paper';
    end;
  end if;
  v_price_set := p_input->'total_cents'<>'null'::jsonb;
  if v_price_set then
    if jsonb_typeof(p_input->'total_cents') is distinct from 'string' then raise exception using errcode='22023',message='invalid_money'; end if;
    v_total := private.sales_money(p_input->>'total_cents');
    if v_total is null or v_total<=0 then raise exception using errcode='22023',message='positive_quotation_price_required'; end if;
  end if;
  if v_paper is not null then
    perform private.sales_record_customer(p_case_id,
      jsonb_build_object('full_name',v_paper->'customer_name','phone',v_paper->'customer_phone','address',v_paper->'customer_address'),
      case when p_input->'follows_customer' is distinct from 'true'::jsonb then (select jsonb_build_object('full_name',d.payload->'paper'->'customer_name',
          'phone',d.payload->'paper'->'customer_phone','address',d.payload->'paper'->'customer_address')
        from private.sales_documents d where d.case_id=p_case_id and d.kind='quotation' order by d.revision desc limit 1) end);
  end if;
  v_doc := private.sales_new_document(p_case_id,'quotation','offered',jsonb_build_object(
    'description',coalesce(btrim(p_input->>'description'),''),'house',v_house,
    'details',v_house,'spec_rows',p_input->'spec_rows','exclusions',p_input->'exclusions',
    'price_set',v_price_set,'design_fee_separate',true,'total_cents',coalesce(v_total,0)::text)
    || case when v_paper is null then '{}'::jsonb else jsonb_build_object('paper',v_paper) end,
    p_document_date => v_date);
  -- ADR 0075: a new revision supersedes older offered ones (cancelled, reason names the new revision)
  update private.sales_documents set state='cancelled',cancelled_by=auth.uid(),cancelled_at=now(),
    cancel_reason='ถูกแทนที่โดยฉบับที่ '||v_doc.revision,version=version+1
    where case_id=p_case_id and kind='quotation' and state='offered' and id<>v_doc.id;
  v_result := private.sales_touch_case(p_case_id,'quotation.issue',jsonb_build_object('document_id',v_doc.id)) || jsonb_build_object('document_id',v_doc.id);
  return private.sales_remember('quotation.issue',p_request_id,v_payload,v_result);
end $function$;

-- `customer_recorded` tells a draft saved from now on from an older one, whose edits never reached the record.
create or replace function private.sales_save_contract_draft(p_case_id uuid, p_version bigint, p_quotation_id uuid, p_input jsonb, p_document_id uuid, p_document_version bigint, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_case private.sales_cases; v_quote private.sales_documents; v_doc private.sales_documents; v_issuer private.sales_issuers;
  v_result jsonb; v_total bigint; v_credit bigint; v_rows jsonb; v_customer jsonb; v_data jsonb; v_terms text; v_paper jsonb;
  v_payload jsonb := jsonb_build_object('case',p_case_id,'version',p_version,'quotation',p_quotation_id,'input',p_input,
    'document',p_document_id,'document_version',p_document_version);
begin
  v_case := private.sales_lock_case(p_case_id,'financial.prepare');
  v_result := private.sales_replay('contract.draft.save',p_request_id,v_payload); if v_result is not null then return v_result; end if;
  if v_case.version is distinct from p_version then raise exception using errcode='PT409',message='stale_case'; end if;
  if v_case.brand<>'BAAN_KUNAPAP' or v_case.status not in ('draft','reserved') then
    raise exception using errcode='22023',message='contract_unavailable'; end if;
  if p_document_id is null then
    if p_document_version is not null or exists(select 1 from private.sales_documents where case_id=p_case_id and kind='contract'
      and state in ('draft','awaiting_signature','signed')) then raise exception using errcode='22023',message='live_contract_exists'; end if;
  else
    select * into v_doc from private.sales_documents where id=p_document_id and case_id=p_case_id and kind='contract' for update;
    if not found or v_doc.state<>'draft' then raise exception using errcode='22023',message='contract_not_draft'; end if;
    if v_doc.version is distinct from p_document_version then raise exception using errcode='PT409',message='stale_document'; end if;
  end if;
  select * into v_quote from private.sales_documents where id=p_quotation_id and case_id=p_case_id and kind='quotation' and state='accepted';
  if not found or coalesce(private.sales_money(v_quote.payload->>'total_cents'),0)<=0 or v_quote.payload->'price_set'='false'::jsonb then
    raise exception using errcode='22023',message='accepted_quotation_required'; end if;
  if jsonb_typeof(p_input) is distinct from 'object' or octet_length(p_input::text)>780000
    or not p_input ?& array['start_date','schedule']
    or exists(select 1 from jsonb_object_keys(p_input) k where k not in ('customer','start_date','schedule','additional_terms','contract_paper','follows_customer'))
    or jsonb_typeof(p_input->'start_date') is distinct from 'string'
    or (p_input->>'start_date' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
      and not (p_input->>'start_date'='' and (p_input ? 'contract_paper' or v_doc.payload ? 'contract_paper'))) then
    raise exception using errcode='22023',message='invalid_contract_draft'; end if;
  perform nullif(p_input->>'start_date','')::date;
  if p_input ? 'additional_terms' and (jsonb_typeof(p_input->'additional_terms') is distinct from 'string'
    or length(p_input->>'additional_terms')>10000) then
    raise exception using errcode='22023',message='invalid_contract_additional_terms'; end if;
  v_terms := case when p_input ? 'additional_terms' then btrim(p_input->>'additional_terms',E' \t\n\r')
    else coalesce(v_doc.payload->>'additional_terms','') end;
  v_customer := case when p_input ? 'customer' then p_input->'customer'
    when v_doc.payload ? 'customer' then v_doc.payload->'customer'
    else jsonb_build_object('full_name',coalesce(nullif(v_quote.payload->'paper'->>'customer_name',''),v_case.customer_snapshot->>'full_name',''),
      'phone',coalesce(nullif(v_quote.payload->'paper'->>'customer_phone',''),v_case.customer_snapshot->>'phone',''),
      'site_address',coalesce(nullif(v_quote.payload->'paper'->>'site_address',''),v_case.details->>'site_address','')) end;
  if jsonb_typeof(v_customer) is distinct from 'object' then raise exception using errcode='22023',message='invalid_contract_customer'; end if;
  if not v_customer ?& array['full_name','phone','site_address']
    or exists(select 1 from jsonb_each(v_customer) f where f.key not in ('full_name','phone','site_address') or jsonb_typeof(f.value)<>'string')
    or length(btrim(coalesce(v_customer->>'full_name',''))) not between 1 and 200
    or length(btrim(coalesce(v_customer->>'phone',''))) not between 1 and 80
    or length(btrim(coalesce(v_customer->>'site_address',''))) not between 1 and 2000 then
    raise exception using errcode='22023',message='invalid_contract_customer'; end if;
  select * into v_issuer from private.sales_issuers where brand=v_case.brand for share;
  if not found then raise exception using errcode='22023',message='issuer_configuration_required'; end if;
  v_paper := case when p_input ? 'contract_paper' then p_input->'contract_paper' else v_doc.payload->'contract_paper' end;
  if (p_input ? 'contract_paper' or v_paper is not null) then
    perform private.sales_validate_contract_paper(v_paper);
  end if;
  v_total := private.sales_money(v_quote.payload->>'total_cents'); v_credit := private.sales_contract_design_credit(p_case_id,v_quote.payload);
  v_rows := private.sales_contract_schedule(v_total,v_credit,p_input->'schedule');
  v_data := jsonb_strip_nulls(jsonb_build_object('quotation_id',v_quote.id,'quotation_number',v_quote.number,'description',v_quote.payload->>'description',
    'details',v_quote.payload->'details','house',v_quote.payload->'house','spec_rows',v_quote.payload->'spec_rows',
    'exclusions',v_quote.payload->'exclusions','contract_text',case when v_paper is null then coalesce(nullif(v_doc.payload->>'contract_text',''),v_issuer.contract_text) end,'total_cents',v_total::text,
    'credit_cents',v_credit::text,'design_fee_separate',v_quote.payload->'design_fee_separate','additional_terms',v_terms,'contract_paper',v_paper,
    'customer',v_customer,'start_date',p_input->>'start_date','schedule_input',p_input->'schedule','schedule',v_rows,
    'customer_recorded',true));
  -- A draft saved before this release has not been compared with the record yet, so what it repeats stays on the paper until the page has shown the difference.
  perform private.sales_record_customer(p_case_id,
    jsonb_build_object('full_name',v_customer->'full_name','phone',v_customer->'phone','address',v_paper->'employer_address'),
    case when p_input->'follows_customer' is distinct from 'true'::jsonb or (p_document_id is not null and not v_doc.payload ? 'customer_recorded')
      then case when p_document_id is null then jsonb_build_object('full_name',v_quote.payload->'paper'->'customer_name',
          'phone',v_quote.payload->'paper'->'customer_phone','address',v_quote.payload->'paper'->'customer_address')
        else jsonb_build_object('full_name',v_doc.payload->'customer'->'full_name','phone',v_doc.payload->'customer'->'phone',
          'address',v_doc.payload->'contract_paper'->'employer_address') end end);
  if p_document_id is null then
    v_doc := private.sales_new_document(p_case_id,'contract','draft',v_data,v_quote.id);
  else
    update private.sales_documents set payload=v_data || jsonb_build_object('is_synthetic',v_doc.payload->'is_synthetic')
        || case when v_doc.payload ? 'replaces_document_id' then jsonb_build_object('replaces_document_id',v_doc.payload->'replaces_document_id') else '{}'::jsonb end,
      parent_id=v_quote.id,version=version+1 where id=p_document_id returning * into v_doc;
  end if;
  update private.sales_documents set customer_snapshot=coalesce(v_doc.customer_snapshot,v_case.customer_snapshot) || jsonb_build_object(
    'full_name',v_customer->>'full_name','phone',v_customer->>'phone',
    'address',coalesce(v_paper->>'employer_address',case when p_document_id is not null then v_doc.customer_snapshot->>'address' end,
      v_quote.payload->'paper'->>'customer_address',v_case.customer_snapshot->>'address','')) where id=v_doc.id;
  update private.sales_cases set list_price_cents=v_total,promotion_price_cents=null,discount_cents=0 where id=p_case_id;
  v_result := private.sales_touch_case(p_case_id,'contract.draft.save',jsonb_build_object('document_id',v_doc.id))
    || jsonb_build_object('document_id',v_doc.id,'document_version',v_doc.version);
  return private.sales_remember('contract.draft.save',p_request_id,v_payload,v_result);
end $function$;

-- 2. The address and the phone may change after signing, with a reason, for later papers only (decision 9). The name is a party to the contract.
create function private.sales_change_customer_contact(p_case_id uuid, p_version bigint, p_input jsonb, p_reason text, p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_case private.sales_cases; v_result jsonb;
  v_payload jsonb := jsonb_build_object('case',p_case_id,'version',p_version,'input',p_input,'reason',p_reason);
begin
  v_case := private.sales_lock_case(p_case_id,'financial.prepare');
  v_result := private.sales_replay('customer.contact',p_request_id,v_payload); if v_result is not null then return v_result; end if;
  if v_case.version is distinct from p_version then raise exception using errcode='PT409',message='stale_case'; end if;
  if v_case.status not in ('contracted','completed') then raise exception using errcode='22023',message='contact_change_unavailable'; end if;
  if length(btrim(coalesce(p_reason,''))) not between 1 and 1000 then raise exception using errcode='22023',message='contact_reason_required'; end if;
  if jsonb_typeof(p_input) is distinct from 'object' then raise exception using errcode='22023',message='invalid_customer_snapshot'; end if;
  if not p_input ?& array['phone','address','address_parts'] or exists(select 1 from jsonb_object_keys(p_input) k where k not in ('phone','address','address_parts'))
    or jsonb_typeof(p_input->'phone') <> 'string' or length(p_input->>'phone') > 80
    or jsonb_typeof(p_input->'address') <> 'string' or length(p_input->>'address') > 2000
    or jsonb_typeof(p_input->'address_parts') <> 'object' then raise exception using errcode='22023',message='invalid_customer_snapshot'; end if;
  if exists(select 1 from jsonb_each(p_input->'address_parts') a where a.key not in ('house_no','moo','soi','road','subdistrict','district','province')
    or jsonb_typeof(a.value) <> 'string' or length(a.value #>> '{}') > 200) then raise exception using errcode='22023',message='invalid_customer_snapshot'; end if;
  if p_input->>'phone' = coalesce(v_case.customer_snapshot->>'phone','') and p_input->>'address' = coalesce(v_case.customer_snapshot->>'address','')
    and not exists(select 1 from jsonb_each_text(p_input->'address_parts') a where a.value <> coalesce(v_case.customer_snapshot->'address_parts'->>a.key,'')) then
    raise exception using errcode='22023',message='contact_unchanged'; end if;
  update private.sales_cases set customer_snapshot = customer_snapshot || p_input where id = p_case_id;
  v_result := private.sales_touch_case(p_case_id,'customer.contact',jsonb_build_object('reason',btrim(p_reason),
    'before',jsonb_build_object('phone',v_case.customer_snapshot->'phone','address',v_case.customer_snapshot->'address','address_parts',v_case.customer_snapshot->'address_parts'),'after',p_input));
  return private.sales_remember('customer.contact',p_request_id,v_payload,v_result);
end $$;
create function public.sales_change_customer_contact(p_case_id uuid, p_version bigint, p_input jsonb, p_reason text, p_request_id uuid)
returns jsonb language sql set search_path = '' as $$ select private.sales_change_customer_contact(p_case_id,p_version,p_input,p_reason,p_request_id) $$;

-- 3. A new Baan Kunapap invoice or receipt ticks the detached house and carries the customer's tax number (decisions 11 and 12).
-- A new amendment prints its old and new amounts.
create or replace function private.sales_new_document(p_case_id uuid, p_kind text, p_state text, p_payload jsonb, p_parent_id uuid DEFAULT NULL::uuid, p_evidence_path text DEFAULT NULL::text, p_document_date date DEFAULT NULL::date)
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
    jsonb_build_object('legal_name',v_issuer.legal_name,'address',v_issuer.address,'tax_id',v_issuer.tax_id,
      'contact',v_issuer.contact,'signer_name',v_issuer.signer_name,'version',v_issuer.version,'brand',v_case.brand),p_evidence_path,
    case when p_state = 'draft' then null else auth.uid() end,case when p_state = 'draft' then null else now() end,auth.uid())
    returning * into v_doc;
  return v_doc;
end $function$;

-- 4. A Baan Kunapap instalment invoice can be cancelled while no money is on it, as a Taraville one can (ADR 0091 decision 7).
-- One that earlier credit covers in full, or that an amendment brought to nothing, is settled, so it stays.
create or replace function private.sales_can_cancel_invoice(p_document_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists(select 1 from private.sales_documents d join private.sales_cases c on c.id=d.case_id
    where d.id=p_document_id and d.kind='invoice' and d.state='issued'
      -- A Baan Kunapap design fee invoice has a cancellation of its own.
      and (c.brand='TARAVILLE' or exists(select 1 from private.sales_invoices i where i.document_id=d.id and (private.sales_invoice_totals(i.id)->>'net_cents')::bigint>0))
      and case when d.payload->>'point'='booking' then c.status='reserved'
          and not exists(select 1 from private.sales_payment_requests r where r.case_id=c.id and r.kind='booking' and r.state='pending')
          and private.sales_booking_received(c.id)<=(d.payload->>'received_cents')::bigint
        else c.status='contracted'
          and not exists(select 1 from private.sales_payment_requests r left join private.sales_invoices i on i.id=r.invoice_id
            where r.case_id=c.id and r.state='pending' and (i.document_id=d.id or (r.is_transfer and d.payload->>'point'='transfer')))
          and (select coalesce(sum(a.amount_cents),0) from private.sales_invoices i join private.sales_allocations a on a.invoice_id=i.id
            where i.document_id=d.id)<=coalesce((d.payload->>'received_cents')::bigint,0) end)
$function$;

-- 5. The text of an addendum is kept from the day it is printed to the day its signed copy is attached.
create table private.sales_addendum_drafts (
  contract_id uuid primary key references private.sales_documents(id),
  input jsonb not null,
  -- Never the same number twice, also after the text was thrown away or attached: a page left open cannot replace what someone else wrote since.
  version integer generated always as identity,
  updated_by uuid not null default auth.uid(),
  updated_at timestamptz not null default now()
);
alter table private.sales_addendum_drafts enable row level security;
revoke all on private.sales_addendum_drafts from public, anon, authenticated;

create function private.sales_addendum_draft(p_contract_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_case_id uuid; v_result jsonb;
begin
  select case_id into v_case_id from private.sales_documents where id = p_contract_id and kind = 'contract';
  perform private.sales_require('financial.view',v_case_id);
  perform private.sales_require('contract.amend',v_case_id);
  select jsonb_build_object('input',input,'version',version,'updated_at',updated_at) into v_result
    from private.sales_addendum_drafts where contract_id = p_contract_id;
  return v_result;
end $$;
create function public.sales_addendum_draft(p_contract_id uuid)
returns jsonb language sql set search_path = '' as $$ select private.sales_addendum_draft(p_contract_id) $$;

-- `p_version` is the kept text this one replaces, null when there was none. Null input throws the text away.
create function private.sales_keep_addendum_draft(p_contract_id uuid, p_version integer, p_input jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_doc private.sales_documents; v_case private.sales_cases; v_version integer;
begin
  select * into v_doc from private.sales_documents where id = p_contract_id;
  v_case := private.sales_lock_case(v_doc.case_id,'contract.amend');
  if v_case.brand <> 'BAAN_KUNAPAP' or v_case.status not in ('contracted','completed') or v_doc.kind <> 'contract' or v_doc.state <> 'signed' then
    raise exception using errcode='22023',message='signed_contract_required'; end if;
  select version into v_version from private.sales_addendum_drafts where contract_id = p_contract_id;
  if v_version is distinct from p_version then raise exception using errcode='PT409',message='stale_document'; end if;
  if p_input is null then delete from private.sales_addendum_drafts where contract_id = p_contract_id; return null; end if;
  if jsonb_typeof(p_input) <> 'object' or octet_length(p_input::text) > 680000
    or exists(select 1 from jsonb_object_keys(p_input) k where k not in ('date','extra_clauses','conditions','notes')) then
    raise exception using errcode='22023',message='invalid_contract_paper'; end if;
  insert into private.sales_addendum_drafts(contract_id,input) values(p_contract_id,p_input)
    on conflict (contract_id) do update set input = excluded.input, version = default, updated_by = auth.uid(), updated_at = now()
    returning version into v_version;
  return jsonb_build_object('version',v_version);
end $$;
create function public.sales_keep_addendum_draft(p_contract_id uuid, p_version integer, p_input jsonb)
returns jsonb language sql set search_path = '' as $$ select private.sales_keep_addendum_draft(p_contract_id,p_version,p_input) $$;

create or replace function private.sales_add_contract_addendum(p_document_id uuid, p_version bigint, p_input jsonb, p_evidence_path text, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_parent private.sales_documents; v_doc private.sales_documents; v_case private.sales_cases; v_result jsonb; v_date date;
  v_payload jsonb := jsonb_build_object('contract',p_document_id,'version',p_version,'input',p_input,'evidence',p_evidence_path);
begin
  select * into v_parent from private.sales_documents where id=p_document_id;
  v_case := private.sales_lock_case(v_parent.case_id,'contract.amend');
  v_result := private.sales_replay('contract.addendum',p_request_id,v_payload); if v_result is not null then return v_result; end if;
  if v_case.version is distinct from p_version then raise exception using errcode='PT409',message='stale_case'; end if;
  select * into v_parent from private.sales_documents where id=p_document_id for share;
  if v_case.brand<>'BAAN_KUNAPAP' or v_case.status not in ('contracted','completed')
    or v_parent.kind<>'contract' or v_parent.state<>'signed' or v_parent.number is null then
    raise exception using errcode='22023',message='signed_contract_required'; end if;
  if jsonb_typeof(p_input) is distinct from 'object' or octet_length(p_input::text)>680000 then
    raise exception using errcode='22023',message='invalid_contract_paper'; end if;
  if exists(select 1 from jsonb_object_keys(p_input) k where k not in ('date','extra_clauses','conditions','notes'))
    or jsonb_typeof(p_input->'date') is distinct from 'string' or p_input->>'date' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
    or jsonb_typeof(p_input->'conditions') is distinct from 'string' or length(p_input->>'conditions')>10000
    or jsonb_typeof(p_input->'notes') is distinct from 'string' or length(p_input->>'notes')>10000 then
    raise exception using errcode='22023',message='invalid_contract_paper'; end if;
  perform private.sales_validate_contract_clauses(p_input->'extra_clauses');
  if jsonb_array_length(p_input->'extra_clauses')=0 and btrim(p_input->>'conditions')='' and btrim(p_input->>'notes')='' then
    raise exception using errcode='22023',message='invalid_contract_paper'; end if;
  v_date := (p_input->>'date')::date;
  if v_date>(now() at time zone 'Asia/Bangkok')::date or v_date<coalesce(nullif(v_parent.payload->'contract_paper'->>'signing_date','')::date,v_parent.document_date) then
    raise exception using errcode='22023',message='invalid_contract_paper'; end if;
  perform private.sales_check_evidence(v_case.id,p_evidence_path,'agreement');
  v_doc := private.sales_new_document(v_case.id,'amendment','draft',
    jsonb_build_object('text_addendum',p_input,'contract_number',v_parent.number,'customer',v_parent.payload->'customer',
      'contract_paper',case when v_parent.payload ? 'contract_paper' then
        v_parent.payload->'contract_paper' || '{"employer_national_id":"","contractor_national_id":"","extra_clauses":[],"conditions":"","notes":""}'::jsonb end),v_parent.id,p_evidence_path,v_date);
  update private.sales_documents set number=private.sales_number(v_case.brand,'A'),state='signed',finalized_by=auth.uid(),finalized_at=now(),
    customer_snapshot=v_parent.customer_snapshot,issuer_snapshot=v_parent.issuer_snapshot,
    payload=jsonb_strip_nulls(payload) || jsonb_build_object('is_synthetic',(payload->>'is_synthetic')::boolean or coalesce((v_parent.payload->>'is_synthetic')::boolean,false))
    where id=v_doc.id;
  delete from private.sales_addendum_drafts where contract_id=v_parent.id;
  v_result := private.sales_touch_case(v_case.id,'contract.addendum',jsonb_build_object('document_id',v_doc.id,'contract_id',v_parent.id))
    || jsonb_build_object('document_id',v_doc.id);
  return private.sales_remember('contract.addendum',p_request_id,v_payload,v_result);
end $function$;

revoke all on function private.sales_change_customer_contact(uuid,bigint,jsonb,text,uuid),public.sales_change_customer_contact(uuid,bigint,jsonb,text,uuid),
  private.sales_addendum_draft(uuid),public.sales_addendum_draft(uuid),
  private.sales_keep_addendum_draft(uuid,integer,jsonb),public.sales_keep_addendum_draft(uuid,integer,jsonb)
  from public,anon,authenticated;
grant execute on function private.sales_change_customer_contact(uuid,bigint,jsonb,text,uuid),public.sales_change_customer_contact(uuid,bigint,jsonb,text,uuid),
  private.sales_addendum_draft(uuid),public.sales_addendum_draft(uuid),
  private.sales_keep_addendum_draft(uuid,integer,jsonb),public.sales_keep_addendum_draft(uuid,integer,jsonb)
  to authenticated;
notify pgrst, 'reload schema';
commit;
