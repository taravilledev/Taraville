-- A Taraville sale whose transfer is recorded keeps its plot and its instalments. Closing it is already refused
-- (20261221100000); changing the plot or amending the contract was not. Same signatures, so the grants stay.
-- BKP never has a transfer date (table constraint), so its amendments are not touched.

CREATE OR REPLACE FUNCTION private.sales_change_signed_plot(p_case_id uuid, p_version bigint, p_unit_id uuid, p_reason text, p_agreement_text text, p_evidence_path text, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_case private.sales_cases;
  v_contract private.sales_documents;
  v_doc private.sales_documents;
  v_plot record;
  v_result jsonb;
  v_payload jsonb := jsonb_build_object('case',p_case_id,'version',p_version,'unit',p_unit_id,
    'reason',p_reason,'agreement_text',p_agreement_text,'evidence',p_evidence_path);
begin
  v_case := private.sales_lock_case(p_case_id,'contract.amend');
  v_result := private.sales_replay('property.plot_amend',p_request_id,v_payload);
  if v_result is not null then return v_result; end if;
  if v_case.version is distinct from p_version then raise exception using errcode='PT409',message='stale_case'; end if;
  if v_case.transfer_date is not null then raise exception using errcode='22023',message='transfer_already_recorded'; end if;
  if v_case.brand<>'TARAVILLE' or v_case.status<>'contracted' or p_unit_id is not distinct from v_case.unit_id
    or length(btrim(coalesce(p_reason,''))) not between 1 and 1000
    or length(btrim(coalesce(p_agreement_text,''))) not between 1 and 100000 then
    raise exception using errcode='22023',message='invalid_signed_plot_change';
  end if;
  perform private.sales_check_evidence(p_case_id,p_evidence_path,'agreement');
  select * into v_contract from private.sales_documents where case_id=p_case_id and kind='contract' and state='signed'
    order by revision desc limit 1;
  if not found then raise exception using errcode='22023',message='signed_contract_required'; end if;
  select u.details,u.code,d.name into v_plot from private.sales_units u join private.sales_developments d on d.id=u.development_id
    where u.id=p_unit_id and u.is_active and d.is_active for share of u,d;
  if not found then raise exception using errcode='22023',message='active_unit_required'; end if;
  update private.sales_reservations set released_at=now(),released_by=auth.uid(),release_reason=p_reason
    where case_id=p_case_id and unit_id=v_case.unit_id and released_at is null;
  if not found then raise exception using errcode='22023',message='active_reservation_required'; end if;
  insert into private.sales_reservations(case_id,unit_id,confirmed_by) values(p_case_id,p_unit_id,auth.uid());
  v_doc := private.sales_new_document(p_case_id,'amendment','signed',jsonb_build_object(
    'reason',p_reason,'agreement_text',p_agreement_text,'total_cents',v_case.net_price_cents::text,
    'previous_unit_id',v_case.unit_id,'new_unit_id',p_unit_id,'development',v_plot.name,'plot',v_plot.code,
    'contract_number',v_contract.number),v_contract.id,p_evidence_path);
  update private.sales_cases set unit_id=p_unit_id,details=v_plot.details where id=p_case_id;
  v_result := private.sales_touch_case(p_case_id,'property.plot_amend',jsonb_build_object('document_id',v_doc.id))
    || jsonb_build_object('document_id',v_doc.id);
  return private.sales_remember('property.plot_amend',p_request_id,v_payload,v_result);
end $function$;

CREATE OR REPLACE FUNCTION private.sales_amend_contract(p_case_id uuid, p_version bigint, p_rows jsonb, p_reason text, p_agreement_text text, p_work_changed boolean, p_evidence_path text, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_case private.sales_cases; v_doc private.sales_documents; v_inst private.sales_instalments; v_invoice private.sales_invoices;
  v_old jsonb; v_row jsonb; v_gross bigint; v_credit bigint; v_total numeric := 0; v_net bigint; v_delta bigint;
  v_result jsonb; v_count integer; v_payload jsonb := jsonb_build_object('case',p_case_id,'version',p_version,'rows',p_rows,
    'reason',p_reason,'agreement_text',p_agreement_text,'work_changed',p_work_changed,'evidence',p_evidence_path);
begin
  v_case := private.sales_lock_case(p_case_id,'contract.amend');
  v_result := private.sales_replay('contract.amend',p_request_id,v_payload); if v_result is not null then return v_result; end if;
  if v_case.version is distinct from p_version then raise exception using errcode='PT409',message='stale_case'; end if;
  if v_case.transfer_date is not null then raise exception using errcode='22023',message='transfer_already_recorded'; end if;
  if v_case.status<>'contracted' or length(btrim(coalesce(p_reason,''))) not between 1 and 1000
    or length(btrim(coalesce(p_agreement_text,''))) not between 1 and 100000 or p_work_changed is null
    or p_rows is null or jsonb_typeof(p_rows)<>'array' then raise exception using errcode='22023',message='invalid_amendment'; end if;
  perform private.sales_check_evidence(p_case_id,p_evidence_path,'agreement');
  select count(*),jsonb_agg(jsonb_build_object('id',id,'label',label,'gross_cents',gross_cents::text,'credit_cents',credit_cents::text,
    'progress_percent',progress_percent,'accepted_at',accepted_at) order by position,id) into v_count,v_old
    from private.sales_instalments where case_id=p_case_id and is_active and charge_kind='house';
  if jsonb_array_length(p_rows)<>v_count or (select count(distinct value->>'id') from jsonb_array_elements(p_rows))<>v_count then
    raise exception using errcode='22023',message='all_active_instalments_required'; end if;
  for v_row in select value from jsonb_array_elements(p_rows) loop
    if jsonb_typeof(v_row)<>'object' or jsonb_typeof(v_row->'gross_cents') is distinct from 'string'
      or jsonb_typeof(v_row->'credit_cents') is distinct from 'string' then raise exception using errcode='22023',message='invalid_amendment_row'; end if;
    select * into v_inst from private.sales_instalments where id=(v_row->>'id')::uuid and case_id=p_case_id and is_active and charge_kind='house';
    if not found then raise exception using errcode='22023',message='instalment_unavailable'; end if;
    v_gross := private.sales_money(v_row->>'gross_cents'); v_credit := private.sales_money(v_row->>'credit_cents');
    if v_gross is null or v_credit is null or v_credit>v_gross then raise exception using errcode='22023',message='invalid_money'; end if;
    v_total := v_total+v_gross;
  end loop;
  if v_total>9223372036854775807 then raise exception using errcode='22023',message='invalid_money'; end if;
  v_doc := private.sales_new_document(p_case_id,'amendment','signed',jsonb_build_object('reason',p_reason,'agreement_text',p_agreement_text,
    'work_changed',p_work_changed,'previous_schedule',v_old,'revised_amounts',p_rows,'total_cents',v_total::text),null,p_evidence_path);
  perform private.sales_reverse_credits(p_case_id,v_doc.id);
  for v_row in select value from jsonb_array_elements(p_rows) loop
    select * into v_inst from private.sales_instalments where id=(v_row->>'id')::uuid for update;
    v_gross := private.sales_money(v_row->>'gross_cents'); v_credit := private.sales_money(v_row->>'credit_cents'); v_net := v_gross-v_credit;
    update private.sales_instalments set gross_cents=v_gross,credit_cents=v_credit,
      accepted_at=case when p_work_changed and needs_acceptance then null else accepted_at end,
      accepted_by=case when p_work_changed and needs_acceptance then null else accepted_by end,
      acceptance_path=case when p_work_changed and needs_acceptance then null else acceptance_path end where id=v_inst.id;
    select * into v_invoice from private.sales_invoices where instalment_id=v_inst.id and cancelled_at is null for update;
    if found then
      if p_work_changed and v_inst.needs_acceptance then
        update private.sales_invoices set cancelled_at=now() where id=v_invoice.id;
        update private.sales_documents set state='cancelled',cancelled_by=auth.uid(),cancelled_at=now(),cancel_reason=left(p_reason,1000),version=version+1
          where id=v_invoice.document_id;
        insert into private.sales_allocations(case_id,root_payment_id,invoice_id,amount_cents,source_kind,source_id,actor_id)
          select p_case_id,root_payment_id,v_invoice.id,-sum(amount_cents)::bigint,'reallocation',v_doc.id,auth.uid()
          from private.sales_allocations where invoice_id=v_invoice.id group by root_payment_id having sum(amount_cents)>0;
      else
        v_delta := v_net-(private.sales_invoice_totals(v_invoice.id)->>'net_cents')::bigint;
        if v_delta<>0 then insert into private.sales_invoice_adjustments(case_id,invoice_id,agreement_id,amount_cents,reason,created_by)
          values(p_case_id,v_invoice.id,v_doc.id,v_delta,p_reason,auth.uid()); end if;
      end if;
    end if;
  end loop;
  perform private.sales_apply_credits(p_case_id,v_doc.id);
  update private.sales_cases set list_price_cents=v_total::bigint,promotion_price_cents=null,discount_cents=0 where id=p_case_id;
  v_result := private.sales_touch_case(p_case_id,'contract.amend',jsonb_build_object('document_id',v_doc.id)) || jsonb_build_object('document_id',v_doc.id);
  return private.sales_remember('contract.amend',p_request_id,v_payload,v_result);
end $function$;
