begin;
-- ADR 0090. A down-payment plan is a plan: one receipt may cover part of an instalment or several of them, oldest first,
-- and what is still unpaid can move into the transfer-day balance. The house price never changes.

-- Money for the plan as a whole; which instalments it covers is decided when the money is confirmed.
alter table private.sales_payment_requests add column is_down boolean not null default false;
alter table private.sales_payment_requests drop constraint sales_payment_requests_check;
alter table private.sales_payment_requests add constraint sales_payment_requests_check
  check ((kind='instalment')=(invoice_id is not null or is_down) and not (is_down and invoice_id is not null));
-- What this instalment gave to the balance; null when it was never moved.
alter table private.sales_instalments add column merged_cents bigint check (merged_cents>0);

-- The down-payment rows of the signed contract, with what each still owes and its planned date.
create function private.sales_down_rows(p_case_id uuid) returns table(id uuid,contract_id uuid,"position" integer,label text,
  gross_cents bigint,credit_cents bigint,is_active boolean,merged_cents bigint,invoice_id uuid,outstanding_cents bigint,plan_date date)
language sql stable security definer set search_path='' as $$
  select s.id,s.contract_id,s.position,s.label,s.gross_cents,s.credit_cents,s.is_active,s.merged_cents,i.id,
    case when not s.is_active then 0 when i.id is null then s.gross_cents-s.credit_cents
      else (private.sales_invoice_totals(i.id)->>'outstanding_cents')::bigint end,
    ((nullif(d.payload->'summary'->>'down_date','')::date)::timestamp+make_interval(months=>(row_number() over(order by s.position))::integer-1))::date
  from private.sales_instalments s join private.sales_cases c on c.id=s.case_id and c.brand='TARAVILLE'
    join private.sales_documents d on d.id=s.contract_id
    left join private.sales_invoices i on i.instalment_id=s.id and i.cancelled_at is null
  where s.case_id=p_case_id and s.charge_kind='house' and s.label like 'เงินดาวน์%'
$$;

-- Spreads one payment over the unpaid down payments, oldest first. A row without a bill gets one, because money is always held against a bill.
create function private.sales_allocate_down(p_case_id uuid,p_root_id uuid,p_amount bigint,p_source text,p_source_id uuid) returns void
language plpgsql security definer set search_path='' as $$
declare v_row record; v_left bigint := p_amount; v_part bigint; v_invoice uuid; v_doc private.sales_documents;
  v_today date := (now() at time zone 'Asia/Bangkok')::date;
begin
  for v_row in select * from private.sales_down_rows(p_case_id) where outstanding_cents>0 order by "position" loop
    exit when v_left=0;
    v_invoice := v_row.invoice_id;
    if v_invoice is null then
      v_doc := private.sales_new_document(p_case_id,'invoice','issued',jsonb_build_object('instalment_id',v_row.id,'label',v_row.label,
        'gross_cents',v_row.gross_cents::text,'credit_cents',v_row.credit_cents::text,'net_cents',(v_row.gross_cents-v_row.credit_cents)::text,
        'due_date',coalesce(v_row.plan_date,v_today),'credit_settled',false),v_row.contract_id);
      insert into private.sales_invoices(case_id,document_id,instalment_id,gross_cents,credit_cents,due_date)
        values(p_case_id,v_doc.id,v_row.id,v_row.gross_cents,v_row.credit_cents,coalesce(v_row.plan_date,v_today)) returning id into v_invoice;
    end if;
    v_part := least(v_left,v_row.outstanding_cents);
    insert into private.sales_allocations(case_id,root_payment_id,invoice_id,amount_cents,source_kind,source_id,actor_id)
      values(p_case_id,p_root_id,v_invoice,v_part,p_source,p_source_id,auth.uid());
    v_left := v_left-v_part;
  end loop;
  if v_left>0 then raise exception using errcode='22023',message='payment_exceeds_down_plan'; end if;
end $$;

-- Adds the check for down-payment money.
CREATE OR REPLACE FUNCTION private.sales_validate_payment(p_request private.sales_payment_requests)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_case private.sales_cases; v_limit numeric; v_paid numeric; v_invoice jsonb; v_bill private.sales_design_invoices;
begin
  select * into v_case from private.sales_cases where id=p_request.case_id;
  if p_request.amount_cents is null or p_request.amount_cents <= 0 or p_request.paid_date is null
    or p_request.paid_date > (now() at time zone 'Asia/Bangkok')::date
    or p_request.kind is null or p_request.kind not in ('design_fee','booking','instalment','unallocated')
    or p_request.method is null or p_request.method not in ('cash','transfer','cheque')
    or length(btrim(coalesce(p_request.payer_name,''))) not between 1 and 300
    or length(btrim(coalesce(p_request.description,''))) not between 1 and 1000
    or (p_request.kind='instalment') is distinct from (p_request.invoice_id is not null or coalesce(p_request.is_down,false)) then
    raise exception using errcode='22023',message='invalid_payment';
  end if;
  if p_request.proof_path is not null or p_request.method <> 'cash' then
    perform private.sales_check_evidence(p_request.case_id,p_request.proof_path,'payment');
  end if;
  if p_request.kind='unallocated' then return; end if;
  if v_case.status='cancelled' then raise exception using errcode='22023',message='case_cancelled'; end if;
  if p_request.is_down then
    if v_case.brand<>'TARAVILLE' or v_case.status<>'contracted' or p_request.invoice_id is not null then
      raise exception using errcode='22023',message='down_payment_unavailable'; end if;
    if p_request.amount_cents>(select coalesce(sum(outstanding_cents),0) from private.sales_down_rows(p_request.case_id)) then
      raise exception using errcode='22023',message='payment_exceeds_down_plan'; end if;
    return;
  end if;
  if p_request.kind='instalment' then
    if not exists(select 1 from private.sales_invoices where id=p_request.invoice_id and case_id=p_request.case_id) then
      raise exception using errcode='22023',message='invoice_unavailable'; end if;
    v_invoice := private.sales_invoice_totals(p_request.invoice_id);
    if not (v_invoice->>'is_active')::boolean or p_request.amount_cents > (v_invoice->>'outstanding_cents')::numeric then
      raise exception using errcode='22023',message='payment_exceeds_outstanding'; end if;
    return;
  end if;
  if p_request.kind='design_fee' then
    if not private.sales_can_collect_design(v_case) then
      raise exception using errcode='22023',message='design_payment_unavailable'; end if;
    select total_cents into v_limit from private.sales_design_plans where case_id=p_request.case_id;
  else
    if v_case.brand <> 'TARAVILLE' or not exists(select 1 from private.sales_reservations
      where case_id=p_request.case_id and released_at is null) then
      raise exception using errcode='22023',message='confirmed_reservation_required'; end if;
    select (s.payload->>'booking_cents')::bigint into v_limit
      from private.sales_documents s join private.sales_units u on u.id=v_case.unit_id
      join private.sales_developments d on d.id=u.development_id
      where s.case_id=v_case.id and s.kind='summary' and s.state='issued'
        and s.payload->>'plot'=u.code and s.payload->>'development'=d.name
        and s.payload->>'total_cents'=v_case.net_price_cents::text
        and not exists(select 1 from private.sales_events e where e.case_id=v_case.id
          and e.action='reservation.change' and e.created_at>=s.created_at)
      order by s.revision desc limit 1;
  end if;
  select coalesce(sum((private.sales_payment_totals(coalesce(root_id,id))->>'paid_cents')::numeric
    -(private.sales_payment_totals(coalesce(root_id,id))->>'refunded_cents')::numeric),0) into v_paid
    from private.sales_payments where case_id=p_request.case_id and kind=p_request.kind and voided_at is null;
  if v_limit is null or v_paid+p_request.amount_cents > v_limit then
    raise exception using errcode='22023',message='payment_exceeds_agreed_total'; end if;
  if p_request.kind<>'design_fee' then return; end if;
  if p_request.design_invoice_id is null then
    -- Persisted legacy requests may still finish; new direct preparation has no stored id.
    if p_request.id is not null and exists(select 1 from private.sales_payment_requests
      where id=p_request.id and case_id=p_request.case_id and kind='design_fee' and design_invoice_id is null) then return; end if;
    raise exception using errcode='22023',message='design_invoice_required';
  end if;
  select * into v_bill from private.sales_design_invoices where id=p_request.design_invoice_id and case_id=p_request.case_id;
  if not found or v_bill.cancelled_at is not null or not exists(select 1 from private.sales_documents where id=v_bill.document_id and state='issued') then
    raise exception using errcode='22023',message='design_invoice_unavailable'; end if;
  if p_request.amount_cents is distinct from v_bill.amount_cents then raise exception using errcode='22023',message='design_bill_full_amount_required'; end if;
  if exists(select 1 from private.sales_payment_requests where design_invoice_id=v_bill.id and state='pending' and id is distinct from p_request.id) then
    raise exception using errcode='PT409',message='design_payment_pending'; end if;
  if exists(select 1 from private.sales_payment_requests where design_invoice_id=v_bill.id and state='confirmed') then
    raise exception using errcode='PT409',message='design_invoice_already_paid'; end if;
end $function$;

-- Adds is_down to the accepted input.
CREATE OR REPLACE FUNCTION private.sales_prepare_payment(p_case_id uuid, p_version bigint, p_input jsonb, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_case private.sales_cases; v_row private.sales_payment_requests;
  v_payload jsonb := jsonb_build_object('case',p_case_id,'version',p_version,'input',p_input); v_result jsonb;
begin
  v_case := private.sales_lock_case(p_case_id,'financial.prepare');
  v_result := private.sales_replay('payment.prepare',p_request_id,v_payload);
  if v_result is not null then return v_result; end if;
  if v_case.version is distinct from p_version then raise exception using errcode='PT409',message='stale_case'; end if;
  if p_input is null or jsonb_typeof(p_input) <> 'object' or exists(select 1 from jsonb_object_keys(p_input) k
    where k not in ('kind','invoice_id','amount_cents','method','paid_date','payer_name','description','proof_path','is_down'))
    or jsonb_typeof(p_input->'amount_cents') is distinct from 'string' then
    raise exception using errcode='22023',message='invalid_payment'; end if;
  v_row.case_id := p_case_id; v_row.invoice_id := nullif(p_input->>'invoice_id','')::uuid;
  v_row.kind := p_input->>'kind'; v_row.amount_cents := private.sales_money(p_input->>'amount_cents');
  v_row.method := p_input->>'method'; v_row.paid_date := (p_input->>'paid_date')::date;
  v_row.payer_name := btrim(p_input->>'payer_name'); v_row.description := btrim(p_input->>'description');
  v_row.proof_path := nullif(p_input->>'proof_path','');
  v_row.is_down := coalesce((p_input->>'is_down')::boolean,false);
  perform private.sales_validate_payment(v_row);
  insert into private.sales_payment_requests(case_id,invoice_id,kind,amount_cents,method,paid_date,payer_name,description,proof_path,is_down,created_by)
    values(p_case_id,v_row.invoice_id,v_row.kind,v_row.amount_cents,v_row.method,v_row.paid_date,v_row.payer_name,
      v_row.description,v_row.proof_path,v_row.is_down,auth.uid()) returning * into v_row;
  v_result := private.sales_touch_case(p_case_id,'payment.prepare',jsonb_build_object('payment_request_id',v_row.id))
    || jsonb_build_object('payment_request_id',v_row.id);
  return private.sales_remember('payment.prepare',p_request_id,v_payload,v_result);
end $function$;

-- Spreads confirmed down-payment money over the plan.
CREATE OR REPLACE FUNCTION private.sales_confirm_payment(p_payment_request_id uuid, p_version bigint, p_funds_confirmed boolean, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_request private.sales_payment_requests; v_payment private.sales_payments; v_doc private.sales_documents;
  v_case private.sales_cases; v_actor public.staff; v_result jsonb;
  v_payload jsonb := jsonb_build_object('payment_request',p_payment_request_id,'version',p_version,'funds_confirmed',p_funds_confirmed);
begin
  select * into v_request from private.sales_payment_requests where id=p_payment_request_id;
  v_case := private.sales_lock_case(v_request.case_id,'financial.confirm');
  perform private.sales_require('receipt.issue',v_case.id); v_actor := private.sales_actor();
  v_result := private.sales_replay('payment.confirm',p_request_id,v_payload);
  if v_result is not null then return v_result; end if;
  select * into v_request from private.sales_payment_requests where id=p_payment_request_id for update;
  if v_request.state <> 'pending' then raise exception using errcode='PT409',message='payment_already_processed'; end if;
  if v_case.version is distinct from p_version then raise exception using errcode='PT409',message='stale_case'; end if;
  if p_funds_confirmed is distinct from true then raise exception using errcode='22023',message='actual_funds_confirmation_required'; end if;
  perform private.sales_validate_payment(v_request);
  insert into private.sales_payments(case_id,request_id,kind,amount_cents,method,paid_date,payer_name,description,proof_path,confirmed_by)
  values(v_case.id,v_request.id,v_request.kind,v_request.amount_cents,v_request.method,v_request.paid_date,
    v_request.payer_name,v_request.description,v_request.proof_path,v_actor.id) returning * into v_payment;
  v_doc := private.sales_new_document(v_case.id,'receipt','issued',jsonb_build_object('payment_id',v_payment.id,
    'root_payment_id',v_payment.id,'kind',v_payment.kind,'amount_cents',v_payment.amount_cents::text,'method',v_payment.method,
    'paid_date',v_payment.paid_date,'payer_name',v_payment.payer_name,'description',v_payment.description,
    'proof_path',v_payment.proof_path,'confirmed_by_name',v_actor.full_name,'invoice_id',v_request.invoice_id));
  insert into private.sales_receipts(case_id,root_payment_id,payment_id,document_id) values(v_case.id,v_payment.id,v_payment.id,v_doc.id);
  if v_request.invoice_id is not null then
    insert into private.sales_allocations(case_id,root_payment_id,invoice_id,amount_cents,source_kind,source_id,actor_id)
    values(v_case.id,v_payment.id,v_request.invoice_id,v_payment.amount_cents,'confirmation',v_payment.id,v_actor.id);
  end if;
  if v_request.is_down then
    perform private.sales_allocate_down(v_case.id,v_payment.id,v_payment.amount_cents,'confirmation',v_payment.id);
  end if;
  update private.sales_payment_requests set state='confirmed',version=version+1 where id=v_request.id;
  v_result := private.sales_touch_case(v_case.id,'payment.confirm',jsonb_build_object('payment_id',v_payment.id,'document_id',v_doc.id))
    || jsonb_build_object('payment_id',v_payment.id,'document_id',v_doc.id,'number',v_doc.number);
  return private.sales_remember('payment.confirm',p_request_id,v_payload,v_result);
end $function$;

-- A corrected down-payment receipt is spread again.
CREATE OR REPLACE FUNCTION private.sales_correct_payment(p_document_id uuid, p_version bigint, p_amount_cents text, p_reason text, p_evidence_path text, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_receipt private.sales_receipts; v_result jsonb; v_is_down boolean;
  v_payload jsonb := jsonb_build_object('document',p_document_id,'version',p_version,'amount',p_amount_cents,'reason',p_reason,'evidence',p_evidence_path);
begin
  select * into v_receipt from private.sales_receipts where document_id=p_document_id;
  perform private.sales_lock_case(v_receipt.case_id,'financial.confirm');
  perform private.sales_require('receipt.cancel',v_receipt.case_id);
  perform private.sales_require('receipt.issue',v_receipt.case_id);
  v_result := private.sales_replay('payment.correct',p_request_id,v_payload);
  if v_result is not null then return v_result; end if;
  if exists(select 1 from private.sales_payments p join private.sales_payment_requests r on r.id=p.request_id
    where p.id=v_receipt.payment_id and r.design_invoice_id is not null) then
    raise exception using errcode='22023',message='design_bill_amount_locked'; end if;
  select r.is_down into v_is_down from private.sales_payments p join private.sales_payment_requests r on r.id=p.request_id where p.id=v_receipt.payment_id;
  if not coalesce(v_is_down,false) then
    return private.sales_correct_payment_before_design_billing(p_document_id,p_version,p_amount_cents,p_reason,p_evidence_path,p_request_id);
  end if;
  v_result := private.sales_correct_payment_before_design_billing(p_document_id,p_version,p_amount_cents,p_reason,p_evidence_path,p_request_id);
  -- Take the old amount back off every bill it covered, then spread the corrected amount again.
  insert into private.sales_allocations(case_id,root_payment_id,invoice_id,amount_cents,source_kind,source_id,actor_id)
    select v_receipt.case_id,v_receipt.root_payment_id,invoice_id,-sum(amount_cents)::bigint,'correction',(v_result->>'payment_id')::uuid,auth.uid()
    from private.sales_allocations where root_payment_id=v_receipt.root_payment_id group by invoice_id having sum(amount_cents)<>0;
  perform private.sales_allocate_down(v_receipt.case_id,v_receipt.root_payment_id,
    (private.sales_payment_totals(v_receipt.root_payment_id)->>'free_cents')::bigint,'correction',(v_result->>'payment_id')::uuid);
  return v_result;
end $function$;

-- The replacement request keeps is_down.
CREATE OR REPLACE FUNCTION private.sales_correct_payment_before_design_billing(p_document_id uuid, p_version bigint, p_amount_cents text, p_reason text, p_evidence_path text, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_receipt private.sales_receipts;
  v_case private.sales_cases;
  v_payment private.sales_payments;
  v_new private.sales_payments;
  v_request private.sales_payment_requests;
  v_doc private.sales_documents;
  v_old_doc private.sales_documents;
  v_root uuid;
  v_amount bigint;
  v_totals jsonb;
  v_invoice jsonb;
  v_delta bigint := 0;
  v_floor numeric;
  v_result jsonb;
  v_payload jsonb := jsonb_build_object('document',p_document_id,'version',p_version,'amount',p_amount_cents,'reason',p_reason,'evidence',p_evidence_path);
begin
  select * into v_receipt from private.sales_receipts where document_id=p_document_id;
  v_case := private.sales_lock_case(v_receipt.case_id,'financial.confirm');
  perform private.sales_require('receipt.cancel',v_case.id);
  perform private.sales_require('receipt.issue',v_case.id);
  v_result := private.sales_replay('payment.correct',p_request_id,v_payload);
  if v_result is not null then return v_result; end if;
  if v_case.version is distinct from p_version then raise exception using errcode='PT409',message='stale_case'; end if;
  select * into v_receipt from private.sales_receipts where document_id=p_document_id for update;
  select * into v_payment from private.sales_payments where id=v_receipt.payment_id for update;
  v_amount := private.sales_money(p_amount_cents);
  if not v_receipt.is_active or v_payment.voided_at is not null or v_amount is null or v_amount<=0 or v_amount=v_payment.amount_cents
    or length(btrim(coalesce(p_reason,''))) not between 1 and 1000 then
    raise exception using errcode='22023',message='invalid_payment_correction';
  end if;
  perform private.sales_check_evidence(v_case.id,p_evidence_path,'payment');
  v_root := coalesce(v_payment.root_id,v_payment.id);
  v_totals := private.sales_payment_totals(v_root);
  v_floor := (v_totals->>'refunded_cents')::numeric+(v_totals->>'credit_cents')::numeric;
  if v_amount<v_floor or v_amount<(v_totals->>'refunded_cents')::numeric+(v_totals->>'reserved_refund_cents')::numeric then
    raise exception using errcode='22023',message='correction_conflicts_with_credit_or_refund';
  end if;
  select * into strict v_request from private.sales_payment_requests where id=v_payment.request_id;
  if v_request.invoice_id is not null then
    v_invoice := private.sales_invoice_totals(v_request.invoice_id);
    if (v_invoice->>'is_active')::boolean and v_amount>v_payment.amount_cents then
      v_delta := v_amount-v_payment.amount_cents;
      if v_delta>(v_invoice->>'outstanding_cents')::numeric then raise exception using errcode='22023',message='correction_exceeds_outstanding'; end if;
    else
      v_delta := least(0,v_amount-v_floor-(v_totals->>'allocated_cents')::numeric)::bigint;
    end if;
  end if;
  update private.sales_payments set voided_by=auth.uid(),voided_at=now(),void_reason=p_reason where id=v_payment.id;
  v_request.amount_cents := v_amount;
  v_request.proof_path := p_evidence_path;
  if v_payment.kind in ('design_fee','booking') and v_case.status in ('draft','reserved') then
    perform private.sales_validate_payment(v_request);
  end if;
  insert into private.sales_payment_requests(case_id,invoice_id,kind,amount_cents,method,paid_date,payer_name,description,proof_path,state,is_down,created_by)
    values(v_case.id,v_request.invoice_id,v_payment.kind,v_amount,v_payment.method,v_payment.paid_date,
      v_payment.payer_name,v_payment.description,p_evidence_path,'confirmed',v_request.is_down,auth.uid()) returning * into v_request;
  insert into private.sales_payments(case_id,root_id,supersedes_id,request_id,kind,amount_cents,method,paid_date,payer_name,description,proof_path,confirmed_by)
    values(v_case.id,v_root,v_payment.id,v_request.id,v_payment.kind,v_amount,v_payment.method,v_payment.paid_date,
      v_payment.payer_name,v_payment.description,p_evidence_path,auth.uid()) returning * into v_new;
  if v_delta<>0 then
    insert into private.sales_allocations(case_id,root_payment_id,invoice_id,amount_cents,source_kind,source_id,actor_id)
      values(v_case.id,v_root,v_request.invoice_id,v_delta,'correction',v_new.id,auth.uid());
  end if;
  select * into strict v_old_doc from private.sales_documents where id=p_document_id;
  update private.sales_receipts set is_active=false where id=v_receipt.id;
  update private.sales_documents set state='cancelled',cancelled_by=auth.uid(),cancelled_at=now(),cancel_reason=p_reason,version=version+1 where id=p_document_id;
  v_doc := private.sales_new_document(v_case.id,'receipt','issued',v_old_doc.payload || jsonb_build_object(
    'payment_id',v_new.id,'amount_cents',v_amount::text,'proof_path',p_evidence_path,'replaces_number',v_old_doc.number,
    'replacement_reason',p_reason,'confirmed_by_name',(select full_name from public.staff where id=auth.uid())),p_document_id);
  insert into private.sales_receipts(case_id,root_payment_id,payment_id,document_id) values(v_case.id,v_root,v_new.id,v_doc.id);
  v_result := private.sales_touch_case(v_case.id,'payment.correct',v_payload || jsonb_build_object('payment_id',v_new.id,'document_id',v_doc.id))
    || jsonb_build_object('payment_id',v_new.id,'document_id',v_doc.id);
  return private.sales_remember('payment.correct',p_request_id,v_payload,v_result);
end $function$;

-- Adds merged_cents and plan_date to each row.
CREATE OR REPLACE FUNCTION private.sales_agreement_detail(p_case_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_result jsonb; v_docs jsonb; v_rows jsonb;
begin
  perform private.sales_require('financial.view',p_case_id);
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'kind',kind,'state',state,'number',number,'revision',revision,
    'payload',payload,'evidence_path',evidence_path,'version',version,'parent_id',parent_id,'customer_snapshot',customer_snapshot,'cancel_reason',cancel_reason) order by created_at,id),'[]') into v_docs
    from private.sales_documents where case_id=p_case_id and kind in ('quotation','contract','amendment','closeout');
  select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'contract_id',s.contract_id,'position',s.position,'label',s.label,
    'charge_kind',s.charge_kind,'gross_cents',s.gross_cents::text,'credit_cents',s.credit_cents::text,'net_cents',(s.gross_cents-s.credit_cents)::text,
    'progress_percent',s.progress_percent,'needs_acceptance',s.needs_acceptance,'accepted_at',s.accepted_at,
    'acceptance_date',s.acceptance_date,'due_date',s.due_date,'acceptance_path',s.acceptance_path,'is_active',s.is_active,'merged_cents',s.merged_cents::text,'plan_date',down.plan_date,'invoice_id',i.id,'invoice_document_id',i.document_id,
    'balance',private.sales_invoice_totals(i.id)) order by s.position,s.id),'[]') into v_rows
    from private.sales_instalments s left join private.sales_invoices i on i.instalment_id=s.id and i.cancelled_at is null
      left join private.sales_down_rows(p_case_id) down on down.id=s.id
    where s.case_id=p_case_id;
  return jsonb_build_object('documents',v_docs,'instalments',v_rows,'is_settled',
    exists(select 1 from jsonb_array_elements(v_rows) r where (r->>'is_active')::boolean)
    and not exists(select 1 from jsonb_array_elements(v_rows) r where (r->>'is_active')::boolean
      and ((r->'balance'->>'is_active')::boolean is distinct from true
        or (r->'balance'->>'outstanding_cents') is distinct from '0'
        or ((r->>'needs_acceptance')::boolean and r->>'accepted_at' is null)))
    and not exists(select 1 from private.sales_refund_requests where case_id=p_case_id and state in ('pending','approved')));
end $function$;

-- Refuses a new down payment while the plan is closed.
CREATE OR REPLACE FUNCTION private.sales_add_down_payment(p_case_id uuid, p_version bigint, p_amount_cents text, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_case private.sales_cases; v_balance private.sales_instalments; v_amount bigint; v_top integer; v_count integer; v_result jsonb;
  v_payload jsonb := jsonb_build_object('case',p_case_id,'version',p_version,'amount',p_amount_cents);
begin
  v_case := private.sales_lock_case(p_case_id,'contract.amend');
  v_result := private.sales_replay('downpayment.add',p_request_id,v_payload);
  if v_result is not null then return v_result; end if;
  if v_case.version is distinct from p_version then raise exception using errcode='PT409',message='stale_case'; end if;
  if v_case.brand<>'TARAVILLE' or v_case.status<>'contracted' then raise exception using errcode='22023',message='down_payment_unavailable'; end if;
  v_amount := private.sales_money(p_amount_cents);
  v_balance := private.sales_balance_row(p_case_id);
  if v_balance.id is null or exists(select 1 from private.sales_invoices where instalment_id=v_balance.id and cancelled_at is null)
    or exists(select 1 from private.sales_documents where case_id=p_case_id and kind='settlement' and state='issued')
    or exists(select 1 from private.sales_instalments where case_id=p_case_id and merged_cents is not null) then
    raise exception using errcode='22023',message='balance_already_billed';
  end if;
  if v_amount is null or v_amount<=0 or v_amount>=v_balance.gross_cents-v_balance.credit_cents then
    raise exception using errcode='22023',message='invalid_down_payment';
  end if;
  select max(position) into v_top from private.sales_instalments where contract_id=v_balance.contract_id;
  if v_top>98 then raise exception using errcode='22023',message='invalid_down_payment'; end if;
  select count(*) into v_count from private.sales_instalments where case_id=p_case_id and is_active and label like 'เงินดาวน์%';
  update private.sales_instalments set position=v_top+2,gross_cents=gross_cents-v_amount where id=v_balance.id;
  insert into private.sales_instalments(case_id,contract_id,position,label,gross_cents,needs_acceptance)
    values(p_case_id,v_balance.contract_id,v_top+1,'เงินดาวน์งวด '||(v_count+1),v_amount,false);
  v_result := private.sales_touch_case(p_case_id,'downpayment.add',jsonb_build_object('amount_cents',v_amount::text));
  return private.sales_remember('downpayment.add',p_request_id,v_payload,v_result);
end $function$;

-- Both directions need an unbilled balance: once it is billed the customer already holds the transfer-day amount.
create function private.sales_open_balance(p_case_id uuid) returns private.sales_instalments
language plpgsql security definer set search_path='' as $$
declare v_case private.sales_cases; v_balance private.sales_instalments;
begin
  select * into v_case from private.sales_cases where id=p_case_id;
  v_balance := private.sales_balance_row(p_case_id);
  if v_case.brand<>'TARAVILLE' or v_case.status<>'contracted' or v_case.transfer_date is not null or v_balance.id is null
    or v_balance.label like 'เงินดาวน์%'
    or exists(select 1 from private.sales_invoices i join private.sales_instalments s on s.id=i.instalment_id
      where i.case_id=p_case_id and i.cancelled_at is null and s.is_active and (s.id=v_balance.id or s.charge_kind='transfer')) then
    raise exception using errcode='22023',message='balance_already_billed';
  end if;
  return v_balance;
end $$;

-- Closes the plan: every unpaid down payment moves into the balance. A row with money on it keeps exactly that money.
create function private.sales_merge_down_payments(p_case_id uuid,p_version bigint,p_request_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_case private.sales_cases; v_balance private.sales_instalments; v_row record; v_kept bigint; v_sum bigint := 0; v_count integer := 0;
  v_result jsonb; v_payload jsonb := jsonb_build_object('case',p_case_id,'version',p_version);
begin
  v_case := private.sales_lock_case(p_case_id,'contract.amend');
  v_result := private.sales_replay('downpayment.merge',p_request_id,v_payload);
  if v_result is not null then return v_result; end if;
  if v_case.version is distinct from p_version then raise exception using errcode='PT409',message='stale_case'; end if;
  v_balance := private.sales_open_balance(p_case_id);
  if exists(select 1 from private.sales_payment_requests r where r.case_id=p_case_id and r.state='pending'
    and (r.is_down or r.invoice_id in (select d.invoice_id from private.sales_down_rows(p_case_id) d))) then
    raise exception using errcode='22023',message='down_payment_pending';
  end if;
  for v_row in select * from private.sales_down_rows(p_case_id) where outstanding_cents>0 order by "position" loop
    v_kept := v_row.gross_cents-v_row.outstanding_cents;
    v_sum := v_sum+v_row.outstanding_cents; v_count := v_count+1;
    -- A second move after a corrected receipt adds to what the row already gave.
    update private.sales_instalments set gross_cents=case when v_kept=0 then gross_cents+coalesce(merged_cents,0) else v_kept end,is_active=v_kept>0,
      merged_cents=coalesce(merged_cents,0)+v_row.outstanding_cents where id=v_row.id;
    if v_row.invoice_id is null then continue; end if;
    if v_kept=0 then
      update private.sales_invoices set cancelled_at=now() where id=v_row.invoice_id;
      update private.sales_documents set state='cancelled',cancelled_by=auth.uid(),cancelled_at=now(),cancel_reason='รวมเข้ายอดวันโอน',version=version+1
        where id=(select document_id from private.sales_invoices where id=v_row.invoice_id);
    else
      insert into private.sales_invoice_adjustments(case_id,invoice_id,agreement_id,amount_cents,reason,created_by)
        values(p_case_id,v_row.invoice_id,v_row.contract_id,-v_row.outstanding_cents,'รวมส่วนที่ยังไม่ชำระเข้ายอดวันโอน',auth.uid());
    end if;
  end loop;
  if v_count=0 then raise exception using errcode='22023',message='no_unpaid_down_payment'; end if;
  update private.sales_instalments set gross_cents=gross_cents+v_sum where id=v_balance.id;
  v_result := private.sales_touch_case(p_case_id,'downpayment.merge',jsonb_build_object('amount_cents',v_sum::text,'count',v_count));
  return private.sales_remember('downpayment.merge',p_request_id,v_payload,v_result);
end $$;

-- Opens the plan again with the amounts it had.
create function private.sales_restore_down_payments(p_case_id uuid,p_version bigint,p_request_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_case private.sales_cases; v_balance private.sales_instalments; v_sum bigint;
  v_result jsonb; v_payload jsonb := jsonb_build_object('case',p_case_id,'version',p_version);
begin
  v_case := private.sales_lock_case(p_case_id,'contract.amend');
  v_result := private.sales_replay('downpayment.restore',p_request_id,v_payload);
  if v_result is not null then return v_result; end if;
  if v_case.version is distinct from p_version then raise exception using errcode='PT409',message='stale_case'; end if;
  v_balance := private.sales_open_balance(p_case_id);
  select sum(merged_cents) into v_sum from private.sales_instalments where case_id=p_case_id and merged_cents is not null;
  if v_sum is null or v_balance.gross_cents-v_sum<v_balance.credit_cents then
    raise exception using errcode='22023',message='down_plan_unavailable'; end if;
  insert into private.sales_invoice_adjustments(case_id,invoice_id,agreement_id,amount_cents,reason,created_by)
    select p_case_id,i.id,s.contract_id,s.merged_cents,'กลับไปผ่อนดาวน์ต่อ',auth.uid()
    from private.sales_instalments s join private.sales_invoices i on i.instalment_id=s.id and i.cancelled_at is null
    where s.case_id=p_case_id and s.is_active and s.merged_cents is not null;
  update private.sales_instalments set gross_cents=case when is_active then gross_cents+merged_cents else gross_cents end,is_active=true,merged_cents=null
    where case_id=p_case_id and merged_cents is not null;
  update private.sales_instalments set gross_cents=gross_cents-v_sum where id=v_balance.id;
  v_result := private.sales_touch_case(p_case_id,'downpayment.restore',jsonb_build_object('amount_cents',v_sum::text));
  return private.sales_remember('downpayment.restore',p_request_id,v_payload,v_result);
end $$;

create function public.sales_merge_down_payments(p_case_id uuid,p_version bigint,p_request_id uuid) returns jsonb
language sql security invoker set search_path='' as $$ select private.sales_merge_down_payments(p_case_id,p_version,p_request_id) $$;
create function public.sales_restore_down_payments(p_case_id uuid,p_version bigint,p_request_id uuid) returns jsonb
language sql security invoker set search_path='' as $$ select private.sales_restore_down_payments(p_case_id,p_version,p_request_id) $$;
revoke all on function private.sales_down_rows(uuid),private.sales_allocate_down(uuid,uuid,bigint,text,uuid),private.sales_open_balance(uuid),
  private.sales_merge_down_payments(uuid,bigint,uuid),public.sales_merge_down_payments(uuid,bigint,uuid),
  private.sales_restore_down_payments(uuid,bigint,uuid),public.sales_restore_down_payments(uuid,bigint,uuid) from public,anon,authenticated;
grant execute on function private.sales_merge_down_payments(uuid,bigint,uuid),public.sales_merge_down_payments(uuid,bigint,uuid),
  private.sales_restore_down_payments(uuid,bigint,uuid),public.sales_restore_down_payments(uuid,bigint,uuid) to authenticated;
commit;
