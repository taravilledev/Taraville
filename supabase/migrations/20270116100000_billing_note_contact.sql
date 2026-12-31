-- The person to ask about paying can differ from note to note (TV-1). It is typed on the note and kept in the note's own copy of the
-- company; the company setting is only what the place starts with and does not change. A note sent without it still takes the setting,
-- so the previous release keeps working on this database.

create or replace function private.sales_billing_note_payload(p_input jsonb) returns jsonb
language plpgsql immutable set search_path='' as $$
declare v_item jsonb; v_items jsonb := '[]'; v_total bigint := 0; v_from text; v_to text;
begin
  if jsonb_typeof(p_input) is distinct from 'object' then return null; end if;
  if exists(select 1 from jsonb_object_keys(p_input) k where k not in ('number','category','instalment_from','instalment_to','items',
      'payment_condition','seller_name','seller_phone','payment_contact'))
    or jsonb_typeof(p_input->'number') is distinct from 'string'
    -- Always four digits, as the company writes it: INV70-005 and INV70-0005 would be the same number twice.
    or p_input->>'number' !~ '^INV[0-9]{2}-[0-9]{4}$' or p_input->>'number' ~ '-0000$'
    or not private.sales_text_between(p_input,'category',0,100)
    or not private.sales_text_between(p_input,'payment_condition',1,300)
    or not private.sales_text_between(p_input,'seller_name',0,200)
    or not private.sales_text_between(p_input,'seller_phone',0,40)
    or not private.sales_text_between(p_input,'payment_contact',0,200)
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

create or replace function private.sales_issue_billing_note(p_case_id uuid, p_version bigint, p_input jsonb, p_request_id uuid) returns jsonb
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
      private.sales_issuer_snapshot(v_issuer) || jsonb_build_object('payment_accounts',v_issuer.payment_accounts,
        'payment_contact',coalesce(btrim(p_input->>'payment_contact'),v_issuer.payment_contact)),
      auth.uid(),now(),auth.uid()) returning id into v_document_id;
  exception when unique_violation then
    -- The case is locked, so its revision cannot clash: only the number can, also with a note issued at the same moment.
    raise exception using errcode='PT409',message='billing_note_number_taken';
  end;
  v_result := private.sales_touch_case(p_case_id,'billing_note.issue',jsonb_build_object('document_id',v_document_id,'number',v_number))
    || jsonb_build_object('document_id',v_document_id);
  return private.sales_remember('billing_note.issue',p_request_id,v_payload,v_result);
end $$;
