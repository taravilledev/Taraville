begin;

-- TV-1: the billing note for work outside the contract (Quality House). It is a document of its own kind:
-- no row in sales_invoices, so it never counts as contract money.

-- Where customers pay. Printed on the billing notes issued after a change; kept on each note as it was.
alter table private.sales_issuers
  add column payment_accounts jsonb not null default '[]'
    check (case when jsonb_typeof(payment_accounts)='array' then jsonb_array_length(payment_accounts)<=6 else false end),
  add column payment_contact text not null default '' check (length(payment_contact)<=200);

alter table private.sales_documents drop constraint sales_documents_kind_check;
alter table private.sales_documents add constraint sales_documents_kind_check
  check (kind in ('summary','booking','quotation','contract','amendment','invoice','receipt','refund','closeout','settlement','billing_note'));

-- A text value of an object, trimmed length within the bounds. A missing key counts as empty.
create function private.sales_text_between(p_value jsonb, p_key text, p_min integer, p_max integer) returns boolean
language sql immutable set search_path='' as $$
  select coalesce(jsonb_typeof(p_value->p_key),'string')='string'
    and length(btrim(coalesce(p_value->>p_key,''))) between p_min and p_max
$$;

create function private.sales_valid_payment_accounts(p_accounts jsonb) returns boolean
language plpgsql immutable set search_path='' as $$
declare v_account jsonb;
begin
  if jsonb_typeof(p_accounts) is distinct from 'array' then return false; end if;
  if jsonb_array_length(p_accounts) > 6 then return false; end if;
  for v_account in select value from jsonb_array_elements(p_accounts) loop
    if not private.sales_text_fields(v_account,array['bank','account_name','account_number'])
      or not private.sales_text_between(v_account,'bank',1,100)
      or not private.sales_text_between(v_account,'account_name',1,200)
      or not private.sales_text_between(v_account,'account_number',1,40) then return false; end if;
  end loop;
  return true;
end $$;

create or replace function private.sales_save_issuer(p_brand text, p_version bigint, p_input jsonb, p_request_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_actor public.staff := private.sales_actor(); v_row private.sales_issuers; v_accounts jsonb := '[]';
  v_payload jsonb := jsonb_build_object('brand',p_brand,'version',p_version,'input',p_input); v_result jsonb;
begin
  if v_actor.role <> 'executive' then raise exception using errcode='42501',message='executive_required'; end if;
  v_result := private.sales_replay('issuer.save',p_request_id,v_payload);
  if v_result is not null then return v_result; end if;
  if p_brand is null or p_brand not in ('BAAN_KUNAPAP','TARAVILLE') or p_input is null
    or jsonb_typeof(p_input) <> 'object' or exists(select 1 from jsonb_object_keys(p_input) k
      where k not in ('legal_name','address','tax_id','contact','contract_text','is_synthetic','contract_text_approved','signer_name','address_parts',
        'payment_accounts','payment_contact'))
    or length(coalesce(p_input->>'signer_name','')) > 200
    or (p_input ? 'address_parts' and not private.sales_text_fields(p_input->'address_parts',
      array['house_no','moo','soi','road','subdistrict','district','province']))
    or (p_input ? 'payment_accounts' and not private.sales_valid_payment_accounts(p_input->'payment_accounts'))
    or (p_input ? 'payment_contact' and (jsonb_typeof(p_input->'payment_contact') is distinct from 'string'
      or not private.sales_text_between(p_input,'payment_contact',0,200)))
    or (p_input ? 'is_synthetic' and jsonb_typeof(p_input->'is_synthetic') is distinct from 'boolean')
    or (p_input ? 'contract_text_approved' and jsonb_typeof(p_input->'contract_text_approved') is distinct from 'boolean')
    or (p_input->'contract_text_approved' = 'true'::jsonb and length(btrim(coalesce(p_input->>'contract_text',''))) = 0) then
    raise exception using errcode='22023',message='invalid_issuer';
  end if;
  if p_input ? 'payment_accounts' then
    select coalesce(jsonb_agg(jsonb_build_object('bank',btrim(a.value->>'bank'),'account_name',btrim(a.value->>'account_name'),
      'account_number',btrim(a.value->>'account_number')) order by a.ordinality),'[]') into v_accounts
      from jsonb_array_elements(p_input->'payment_accounts') with ordinality a;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('sales.issuer.' || p_brand,0));
  select * into v_row from private.sales_issuers where brand=p_brand for update;
  if p_version is distinct from coalesce(v_row.version,0) then raise exception using errcode='PT409',message='stale_issuer'; end if;
  insert into private.sales_issuers(brand,legal_name,address,tax_id,contact,contract_text,is_synthetic,contract_text_approved,signer_name,address_parts,
    payment_accounts,payment_contact,updated_by)
  values(p_brand,btrim(p_input->>'legal_name'),btrim(p_input->>'address'),coalesce(p_input->>'tax_id',''),
    coalesce(p_input->>'contact',''),coalesce(p_input->>'contract_text',''),false,coalesce((p_input->>'contract_text_approved')::boolean,false),
    btrim(coalesce(p_input->>'signer_name','')),coalesce(p_input->'address_parts','{}'::jsonb),
    v_accounts,btrim(coalesce(p_input->>'payment_contact','')),v_actor.id)
  on conflict(brand) do update set legal_name=excluded.legal_name,address=excluded.address,tax_id=excluded.tax_id,
    contact=excluded.contact,contract_text=excluded.contract_text,contract_text_approved=excluded.contract_text_approved,
    signer_name=excluded.signer_name,
    -- A key that is absent keeps what was saved.
    address_parts=case when p_input ? 'address_parts' then excluded.address_parts else private.sales_issuers.address_parts end,
    payment_accounts=case when p_input ? 'payment_accounts' then excluded.payment_accounts else private.sales_issuers.payment_accounts end,
    payment_contact=case when p_input ? 'payment_contact' then excluded.payment_contact else private.sales_issuers.payment_contact end,
    version=private.sales_issuers.version+1,updated_by=v_actor.id,updated_at=now() returning * into v_row;
  insert into private.sales_events(actor_id,action,detail) values(v_actor.id,'issuer.save',jsonb_build_object('brand',p_brand,'version',v_row.version));
  return private.sales_remember('issuer.save',p_request_id,v_payload,jsonb_build_object('version',v_row.version));
end $$;

-- The two-digit Buddhist year of today, and the number after the highest one of that year. A cancelled note keeps its number.
create function private.sales_billing_note_year() returns text
language sql stable set search_path='' as $$
  select right((extract(year from now() at time zone 'Asia/Bangkok')::integer + 543)::text,2)
$$;

-- Not marked stable: PostgREST would run it read-only, and the permission check locks the staff row.
create function private.sales_next_billing_note(p_case_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_year text := private.sales_billing_note_year();
begin
  perform private.sales_require('billing.issue',p_case_id);
  perform private.sales_require('financial.view',p_case_id);
  return jsonb_build_object('year',v_year,'next',(select max(split_part(number,'-',2)::integer)+1 from private.sales_documents
    where kind='billing_note' and number like 'INV'||v_year||'-%'));
end $$;

-- The validated, trimmed input with the total worked out here; null when it breaks a rule.
create function private.sales_billing_note_payload(p_input jsonb) returns jsonb
language plpgsql immutable set search_path='' as $$
declare v_item jsonb; v_items jsonb := '[]'; v_total bigint := 0; v_from text; v_to text;
begin
  if jsonb_typeof(p_input) is distinct from 'object' then return null; end if;
  if exists(select 1 from jsonb_object_keys(p_input) k where k not in ('number','category','instalment_from','instalment_to','items',
      'payment_condition','seller_name','seller_phone'))
    or jsonb_typeof(p_input->'number') is distinct from 'string'
    -- INV70-0005 and INV70-005 would be the same number twice, so a fourth digit is only for 1000 and up.
    or p_input->>'number' !~ '^INV[0-9]{2}-([0-9]{3}|[1-9][0-9]{3})$' or p_input->>'number' ~ '-000$'
    or not private.sales_text_between(p_input,'category',0,100)
    or not private.sales_text_between(p_input,'payment_condition',1,300)
    or not private.sales_text_between(p_input,'seller_name',0,200)
    or not private.sales_text_between(p_input,'seller_phone',0,40)
    or jsonb_typeof(p_input->'items') is distinct from 'array' then return null; end if;

  v_from := nullif(p_input->'instalment_from','null')::text; v_to := nullif(p_input->'instalment_to','null')::text;
  if (v_from is null) <> (v_to is null) then return null; end if;
  if v_from is not null then
    if v_from !~ '^[1-9][0-9]?$' or v_to !~ '^[1-9][0-9]?$' then return null; end if;
    if v_from::integer > v_to::integer then return null; end if;
  end if;

  if jsonb_array_length(p_input->'items') not between 1 and 20 then return null; end if;
  for v_item in select value from jsonb_array_elements(p_input->'items') loop
    if not private.sales_text_fields(v_item,array['title','detail','amount_cents','remark'],1000)
      or not private.sales_text_between(v_item,'title',1,200)
      or not private.sales_text_between(v_item,'remark',0,200)
      or coalesce(v_item->>'amount_cents','') !~ '^[1-9][0-9]{0,14}$' then return null; end if;
    v_total := v_total + (v_item->>'amount_cents')::bigint;
    v_items := v_items || jsonb_build_object('title',btrim(v_item->>'title'),'detail',btrim(coalesce(v_item->>'detail','')),
      'amount_cents',v_item->>'amount_cents','remark',btrim(coalesce(v_item->>'remark','')));
  end loop;

  return jsonb_build_object('category',btrim(coalesce(p_input->>'category','')),'instalment_from',v_from::integer,'instalment_to',v_to::integer,
    'items',v_items,'payment_condition',btrim(p_input->>'payment_condition'),'seller_name',btrim(coalesce(p_input->>'seller_name','')),
    'seller_phone',btrim(coalesce(p_input->>'seller_phone','')),'amount_cents',v_total::text);
end $$;

create function private.sales_issue_billing_note(p_case_id uuid, p_version bigint, p_input jsonb, p_request_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_case private.sales_cases; v_issuer private.sales_issuers; v_note jsonb; v_number text := p_input->>'number'; v_tax_id text;
  v_synthetic boolean; v_document_id uuid; v_result jsonb;
  v_payload jsonb := jsonb_build_object('case',p_case_id,'version',p_version,'input',p_input);
begin
  v_case := private.sales_lock_case(p_case_id,'billing.issue');
  v_result := private.sales_replay('billing_note.issue',p_request_id,v_payload); if v_result is not null then return v_result; end if;
  if v_case.version is distinct from p_version then raise exception using errcode='PT409',message='stale_case'; end if;
  if v_case.brand<>'BAAN_KUNAPAP' or v_case.status not in ('contracted','completed') then
    raise exception using errcode='22023',message='billing_note_unavailable'; end if;
  select * into v_issuer from private.sales_issuers where brand=v_case.brand;
  if not found then raise exception using errcode='22023',message='issuer_configuration_required'; end if;
  if jsonb_array_length(v_issuer.payment_accounts)=0 then
    raise exception using errcode='22023',message='billing_note_accounts_required'; end if;
  v_note := private.sales_billing_note_payload(p_input);
  if v_note is null then raise exception using errcode='22023',message='invalid_billing_note'; end if;
  if substr(v_number,4,2)<>private.sales_billing_note_year() then
    raise exception using errcode='22023',message='billing_note_year_changed'; end if;

  select privacy_mode='synthetic' into v_synthetic from public.leads where id=v_case.lead_id;
  select nullif(payload->'contract_paper'->>'employer_national_id','') into v_tax_id
    from private.sales_documents where case_id=p_case_id and kind='contract' and state='signed' order by revision desc limit 1;
  begin
    insert into private.sales_documents(case_id,kind,number,revision,state,document_date,payload,customer_snapshot,issuer_snapshot,
      finalized_by,finalized_at,created_by)
    values(p_case_id,'billing_note',v_number,
      (select coalesce(max(revision),0)+1 from private.sales_documents where case_id=p_case_id and kind='billing_note'),
      'issued',(now() at time zone 'Asia/Bangkok')::date,
      v_note || jsonb_build_object('biller_name',(select full_name from public.staff where id=auth.uid()),
        'is_synthetic',coalesce(v_synthetic,false) or v_issuer.is_synthetic),
      v_case.customer_snapshot || case when v_tax_id is null then '{}'::jsonb else jsonb_build_object('tax_id',v_tax_id) end,
      private.sales_issuer_snapshot(v_issuer) || jsonb_build_object('payment_accounts',v_issuer.payment_accounts,'payment_contact',v_issuer.payment_contact),
      auth.uid(),now(),auth.uid()) returning id into v_document_id;
  exception when unique_violation then
    -- The case is locked, so its revision cannot clash: only the number can, also with a note issued at the same moment.
    raise exception using errcode='PT409',message='billing_note_number_taken';
  end;
  v_result := private.sales_touch_case(p_case_id,'billing_note.issue',jsonb_build_object('document_id',v_document_id,'number',v_number))
    || jsonb_build_object('document_id',v_document_id);
  return private.sales_remember('billing_note.issue',p_request_id,v_payload,v_result);
end $$;

-- Allowed in every status of the project: a note of a cancelled project can still be wrong.
create function private.sales_cancel_billing_note(p_document_id uuid, p_version bigint, p_reason text, p_request_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_doc private.sales_documents; v_case private.sales_cases; v_result jsonb;
  v_payload jsonb := jsonb_build_object('document_id',p_document_id,'version',p_version,'reason',p_reason);
begin
  select * into v_doc from private.sales_documents where id=p_document_id;
  v_case := private.sales_lock_case(v_doc.case_id,'billing.issue');
  v_result := private.sales_replay('billing_note.cancel',p_request_id,v_payload); if v_result is not null then return v_result; end if;
  if v_case.version is distinct from p_version then raise exception using errcode='PT409',message='stale_case'; end if;
  -- Read again under the lock.
  select * into v_doc from private.sales_documents where id=p_document_id;
  if v_doc.kind<>'billing_note' or v_doc.state<>'issued' then
    raise exception using errcode='22023',message='billing_note_unavailable'; end if;
  if length(btrim(coalesce(p_reason,''))) not between 1 and 1000 then
    raise exception using errcode='22023',message='billing_note_cancel_reason_required'; end if;
  update private.sales_documents set state='cancelled',cancelled_at=now(),cancelled_by=auth.uid(),cancel_reason=btrim(p_reason),version=version+1
    where id=p_document_id;
  v_result := private.sales_touch_case(v_case.id,'billing_note.cancel',v_payload);
  return private.sales_remember('billing_note.cancel',p_request_id,v_payload,v_result);
end $$;

create function public.sales_next_billing_note(p_case_id uuid) returns jsonb
language sql security invoker set search_path='' as $$ select private.sales_next_billing_note(p_case_id) $$;
create function public.sales_issue_billing_note(p_case_id uuid, p_version bigint, p_input jsonb, p_request_id uuid) returns jsonb
language sql security invoker set search_path='' as $$ select private.sales_issue_billing_note(p_case_id,p_version,p_input,p_request_id) $$;
create function public.sales_cancel_billing_note(p_document_id uuid, p_version bigint, p_reason text, p_request_id uuid) returns jsonb
language sql security invoker set search_path='' as $$ select private.sales_cancel_billing_note(p_document_id,p_version,p_reason,p_request_id) $$;

revoke all on function private.sales_text_between(jsonb,text,integer,integer), private.sales_valid_payment_accounts(jsonb),
  private.sales_billing_note_year(), private.sales_billing_note_payload(jsonb),
  private.sales_next_billing_note(uuid), private.sales_issue_billing_note(uuid,bigint,jsonb,uuid), private.sales_cancel_billing_note(uuid,bigint,text,uuid),
  public.sales_next_billing_note(uuid), public.sales_issue_billing_note(uuid,bigint,jsonb,uuid), public.sales_cancel_billing_note(uuid,bigint,text,uuid)
  from public, anon, authenticated;
grant execute on function
  private.sales_next_billing_note(uuid), private.sales_issue_billing_note(uuid,bigint,jsonb,uuid), private.sales_cancel_billing_note(uuid,bigint,text,uuid),
  public.sales_next_billing_note(uuid), public.sales_issue_billing_note(uuid,bigint,jsonb,uuid), public.sales_cancel_billing_note(uuid,bigint,text,uuid)
  to authenticated;

-- What the project page reads: the accounts of the company, and the first item of each note.
create or replace function pg_temp.patch(p_function regproc, p_old text, p_new text) returns void language plpgsql as $$
declare v_definition text := pg_get_functiondef(p_function);
begin
  if (length(v_definition)-length(replace(v_definition,p_old,'')))/length(p_old)<>1 then
    raise exception 'Unexpected definition of %',p_function; end if;
  execute replace(v_definition,p_old,p_new);
end $$;
select pg_temp.patch('private.sales_financial_detail','''contact'',i.contact)',
  '''contact'',i.contact,''payment_accounts'',i.payment_accounts,''payment_contact'',i.payment_contact)');
select pg_temp.patch('private.sales_financial_detail_before_design_billing','''booking_cents'',payload->>''booking_cents'')',
  '''booking_cents'',payload->>''booking_cents'',
    ''first_item_title'',case when kind=''billing_note'' then payload->''items''->0->>''title'' end,
    ''item_count'',case when kind=''billing_note'' then jsonb_array_length(payload->''items'') end)');

commit;
