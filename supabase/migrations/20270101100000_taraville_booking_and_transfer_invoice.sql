begin;

-- ADR 0091: the booking and the transfer day each get one invoice, and a short transfer-day payment says what it clears first.
alter table private.sales_payment_requests add column is_transfer boolean not null default false,
  add column clears_first text check (clears_first in ('house','charges'));
alter table private.sales_payment_requests drop constraint sales_payment_requests_check;
alter table private.sales_payment_requests add constraint sales_payment_requests_check check (
  (invoice_id is not null)::integer+is_down::integer+is_transfer::integer=(kind='instalment')::integer and (is_transfer or clears_first is null));
-- The transfer-day invoice is one paper over several rows.
alter table private.sales_invoices drop constraint sales_invoices_document_id_key;
create index sales_invoices_document on private.sales_invoices(document_id);

-- The balance and the transfer charges, once the transfer-day amount is set.
create function private.sales_transfer_rows(p_case_id uuid) returns table(id uuid, contract_id uuid, "position" integer, label text, charge_kind text,
  gross_cents bigint, credit_cents bigint, invoice_id uuid, document_id uuid, outstanding_cents bigint)
language sql stable security definer set search_path='' as $$
  select s.id,s.contract_id,s.position,s.label,s.charge_kind,s.gross_cents,s.credit_cents,i.id,i.document_id,
    case when i.id is null then s.gross_cents-s.credit_cents else (private.sales_invoice_totals(i.id)->>'outstanding_cents')::bigint end
  from private.sales_instalments s join private.sales_cases c on c.id=s.case_id and c.brand='TARAVILLE' and c.status='contracted'
    left join private.sales_invoices i on i.instalment_id=s.id and i.cancelled_at is null
  where s.case_id=p_case_id and s.is_active and (s.charge_kind='transfer' or s.label='ยอดคงเหลือ')
    and exists(select 1 from private.sales_documents d where d.case_id=p_case_id and d.kind='settlement' and d.state='issued')
$$;

create function private.sales_validate_transfer_payment(p_request private.sales_payment_requests) returns void
language plpgsql stable security definer set search_path='' as $$
declare v_limit bigint; v_sides integer;
begin
  select sum(outstanding_cents),count(distinct charge_kind) filter (where outstanding_cents>0) into v_limit,v_sides
    from private.sales_transfer_rows(p_request.case_id);
  if v_limit is null or p_request.invoice_id is not null or p_request.is_down then
    raise exception using errcode='22023',message='transfer_payment_unavailable'; end if;
  if p_request.amount_cents>v_limit then raise exception using errcode='22023',message='payment_exceeds_outstanding'; end if;
  -- Short, with both the house and the charges still owed: someone has to say which is cleared first.
  if p_request.amount_cents<v_limit and v_sides=2 and p_request.clears_first is null then
    raise exception using errcode='22023',message='clears_first_required'; end if;
end $$;

-- Spreads one payment over the rows of its point: down payments oldest first, transfer day house or charges first.
drop function private.sales_allocate_down;
create function private.sales_allocate_rows(p_request private.sales_payment_requests, p_root_id uuid, p_amount bigint, p_source text, p_source_id uuid) returns void
language plpgsql security definer set search_path='' as $$
declare v_row record; v_left bigint := p_amount; v_part bigint; v_invoice uuid;
begin
  for v_row in
    select r.id,r.gross_cents,r.credit_cents,r.invoice_id,r.outstanding_cents,0 part,r.position from private.sales_down_rows(p_request.case_id) r
      where p_request.is_down and r.outstanding_cents>0
    union all
    select r.id,r.gross_cents,r.credit_cents,r.invoice_id,r.outstanding_cents,
      case when (r.charge_kind='transfer')=(coalesce(p_request.clears_first,'house')='charges') then 0 else 1 end,r.position
      from private.sales_transfer_rows(p_request.case_id) r where p_request.is_transfer and r.outstanding_cents>0
    order by part,"position"
  loop
    exit when v_left=0;
    v_invoice := v_row.invoice_id;
    if v_invoice is null then
      insert into private.sales_invoices(case_id,instalment_id,gross_cents,credit_cents)
        values(p_request.case_id,v_row.id,v_row.gross_cents,v_row.credit_cents) returning id into v_invoice;
    end if;
    v_part := least(v_left,v_row.outstanding_cents);
    insert into private.sales_allocations(case_id,root_payment_id,invoice_id,amount_cents,source_kind,source_id,actor_id)
      values(p_request.case_id,p_root_id,v_invoice,v_part,p_source,p_source_id,auth.uid());
    v_left := v_left-v_part;
  end loop;
  if v_left>0 then raise exception using errcode='22023',
    message=case when p_request.is_down then 'payment_exceeds_down_plan' else 'payment_exceeds_outstanding' end; end if;
end $$;

create or replace function private.sales_correct_payment(p_document_id uuid, p_version bigint, p_amount_cents text, p_reason text, p_evidence_path text, p_request_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_receipt private.sales_receipts; v_result jsonb; v_request private.sales_payment_requests;
  v_payload jsonb := jsonb_build_object('document',p_document_id,'version',p_version,'amount',p_amount_cents,'reason',p_reason,'evidence',p_evidence_path);
begin
  select * into v_receipt from private.sales_receipts where document_id=p_document_id;
  perform private.sales_lock_case(v_receipt.case_id,'financial.confirm');
  perform private.sales_require('receipt.cancel',v_receipt.case_id);
  perform private.sales_require('receipt.issue',v_receipt.case_id);
  v_result := private.sales_replay('payment.correct',p_request_id,v_payload);
  if v_result is not null then return v_result; end if;
  select r.* into v_request from private.sales_payments p join private.sales_payment_requests r on r.id=p.request_id where p.id=v_receipt.payment_id;
  if v_request.design_invoice_id is not null then
    raise exception using errcode='22023',message='design_bill_amount_locked'; end if;
  v_result := private.sales_correct_payment_before_design_billing(p_document_id,p_version,p_amount_cents,p_reason,p_evidence_path,p_request_id);
  if not (coalesce(v_request.is_down,false) or coalesce(v_request.is_transfer,false)) then return v_result; end if;
  -- Take the old amount back off every row it covered, then spread the corrected amount again.
  insert into private.sales_allocations(case_id,root_payment_id,invoice_id,amount_cents,source_kind,source_id,actor_id)
    select v_receipt.case_id,v_receipt.root_payment_id,invoice_id,-sum(amount_cents)::bigint,'correction',(v_result->>'payment_id')::uuid,auth.uid()
    from private.sales_allocations where root_payment_id=v_receipt.root_payment_id group by invoice_id having sum(amount_cents)<>0;
  perform private.sales_allocate_rows(v_request,v_receipt.root_payment_id,
    (private.sales_payment_totals(v_receipt.root_payment_id)->>'free_cents')::bigint,'correction',(v_result->>'payment_id')::uuid);
  return v_result;
end $$;

-- The open booking invoice: a paper only, because booking money is counted by its kind and not held against a row.
create function private.sales_booking_invoice(p_case_id uuid) returns table(document_id uuid, number text, due_date date, outstanding_cents bigint)
language sql stable security definer set search_path='' as $$
  select d.id,d.number,(d.payload->>'due_date')::date,
    greatest(0,(d.payload->>'gross_cents')::numeric-private.sales_booking_received(p_case_id))::bigint
  from private.sales_documents d join private.sales_cases c on c.id=d.case_id and c.status='reserved'
  where d.case_id=p_case_id and d.kind='invoice' and d.state='issued' and d.payload->>'point'='booking'
$$;

create function private.sales_void_booking_invoice(p_case_id uuid, p_reason text) returns void
language sql security definer set search_path='' as $$
  update private.sales_documents set state='cancelled',cancelled_at=now(),cancelled_by=auth.uid(),cancel_reason=p_reason,version=version+1
    where case_id=p_case_id and kind='invoice' and state='issued' and payload->>'point'='booking'
$$;

create function private.sales_issue_booking_invoice(p_case_id uuid, p_version bigint, p_due_date date, p_request_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_case private.sales_cases; v_contract private.sales_documents; v_doc private.sales_documents; v_gross bigint; v_received bigint; v_result jsonb;
  v_payload jsonb := jsonb_build_object('case',p_case_id,'version',p_version,'due_date',p_due_date);
begin
  v_case := private.sales_lock_case(p_case_id,'billing.issue');
  v_result := private.sales_replay('invoice.booking',p_request_id,v_payload); if v_result is not null then return v_result; end if;
  if v_case.version is distinct from p_version then raise exception using errcode='PT409',message='stale_case'; end if;
  if p_due_date is null then raise exception using errcode='22023',message='invoice_due_date_required'; end if;
  select * into v_contract from private.sales_current_booking(p_case_id);
  if v_contract.id is null or v_case.status<>'reserved' then
    raise exception using errcode='22023',message='reservation_contract_required'; end if;
  v_gross := (v_contract.payload->>'booking_cents')::bigint;
  v_received := private.sales_booking_received(p_case_id)::bigint;
  if v_received>=v_gross then raise exception using errcode='22023',message='nothing_to_bill'; end if;
  if exists(select 1 from private.sales_booking_invoice(p_case_id)) then
    raise exception using errcode='PT409',message='invoice_already_issued'; end if;
  v_doc := private.sales_new_document(p_case_id,'invoice','issued',jsonb_build_object('point','booking','label','เงินจอง',
    'gross_cents',v_gross::text,'credit_cents','0','received_cents',v_received::text,'net_cents',(v_gross-v_received)::text,
    'due_date',p_due_date,'credit_settled',false),v_contract.id);
  v_result := private.sales_touch_case(p_case_id,'invoice.booking',jsonb_build_object('document_id',v_doc.id)) || jsonb_build_object('document_id',v_doc.id);
  return private.sales_remember('invoice.booking',p_request_id,v_payload,v_result);
end $$;

create function private.sales_issue_transfer_invoice(p_case_id uuid, p_version bigint, p_due_date date, p_request_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_case private.sales_cases; v_doc private.sales_documents; v_row record; v_gross bigint; v_credit bigint; v_net bigint; v_contract uuid; v_lines jsonb; v_result jsonb;
  v_payload jsonb := jsonb_build_object('case',p_case_id,'version',p_version,'due_date',p_due_date);
begin
  v_case := private.sales_lock_case(p_case_id,'billing.issue');
  v_result := private.sales_replay('invoice.transfer',p_request_id,v_payload); if v_result is not null then return v_result; end if;
  if v_case.version is distinct from p_version then raise exception using errcode='PT409',message='stale_case'; end if;
  if p_due_date is null then raise exception using errcode='22023',message='invoice_due_date_required'; end if;
  if not exists(select 1 from private.sales_transfer_rows(p_case_id)) then
    raise exception using errcode='22023',message='transfer_amount_required'; end if;
  if exists(select 1 from private.sales_transfer_rows(p_case_id) where document_id is not null and outstanding_cents>0) then
    raise exception using errcode='PT409',message='invoice_already_issued'; end if;
  -- Rows already paid in full are left out; each row left keeps its own amount on the paper.
  select sum(gross_cents),sum(credit_cents),sum(outstanding_cents),(array_agg(contract_id))[1],
    jsonb_agg(jsonb_build_object('label',label,'amount_cents',gross_cents::text) order by "position")
    into v_gross,v_credit,v_net,v_contract,v_lines from private.sales_transfer_rows(p_case_id) where outstanding_cents>0;
  if v_net is null then raise exception using errcode='22023',message='nothing_to_bill'; end if;
  v_doc := private.sales_new_document(p_case_id,'invoice','issued',jsonb_build_object('point','transfer','label','ยอดชำระวันโอน','lines',v_lines,
    'gross_cents',v_gross::text,'credit_cents',v_credit::text,'received_cents',(v_gross-v_credit-v_net)::text,'net_cents',v_net::text,
    'due_date',p_due_date,'credit_settled',false),v_contract);
  for v_row in select * from private.sales_transfer_rows(p_case_id) where outstanding_cents>0 loop
    if v_row.invoice_id is null then
      insert into private.sales_invoices(case_id,document_id,instalment_id,gross_cents,credit_cents,due_date)
        values(p_case_id,v_doc.id,v_row.id,v_row.gross_cents,v_row.credit_cents,p_due_date);
    else
      update private.sales_invoices set document_id=v_doc.id,due_date=p_due_date where id=v_row.invoice_id;
    end if;
  end loop;
  v_result := private.sales_touch_case(p_case_id,'invoice.transfer',jsonb_build_object('document_id',v_doc.id)) || jsonb_build_object('document_id',v_doc.id);
  return private.sales_remember('invoice.transfer',p_request_id,v_payload,v_result);
end $$;

-- Cancelling names the paper, because one paper may cover several rows or none.
drop function public.sales_cancel_invoice(uuid,bigint,text,uuid);
drop function private.sales_cancel_invoice(uuid,bigint,text,uuid);
drop function private.sales_can_cancel_invoice(uuid);

-- Only money received after the paper was issued ties it down; what came in before is stated on it as received_cents.
create function private.sales_can_cancel_invoice(p_document_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from private.sales_documents d join private.sales_cases c on c.id=d.case_id
    where d.id=p_document_id and d.kind='invoice' and d.state='issued' and c.brand='TARAVILLE'
      and case when d.payload->>'point'='booking' then c.status='reserved'
          and not exists(select 1 from private.sales_payment_requests r where r.case_id=c.id and r.kind='booking' and r.state='pending')
          and private.sales_booking_received(c.id)<=(d.payload->>'received_cents')::bigint
        else c.status='contracted'
          and not exists(select 1 from private.sales_payment_requests r left join private.sales_invoices i on i.id=r.invoice_id
            where r.case_id=c.id and r.state='pending' and (i.document_id=d.id or (r.is_transfer and d.payload->>'point'='transfer')))
          and (select coalesce(sum(a.amount_cents),0) from private.sales_invoices i join private.sales_allocations a on a.invoice_id=i.id
            where i.document_id=d.id)<=coalesce((d.payload->>'received_cents')::bigint,0) end)
$$;

create function private.sales_cancel_invoice(p_document_id uuid, p_version bigint, p_reason text, p_request_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_doc private.sales_documents; v_case private.sales_cases; v_result jsonb;
  v_payload jsonb := jsonb_build_object('document_id',p_document_id,'version',p_version,'reason',p_reason);
begin
  select * into v_doc from private.sales_documents where id=p_document_id;
  v_case := private.sales_lock_case(v_doc.case_id,'billing.issue');
  v_result := private.sales_replay('invoice.cancel',p_request_id,v_payload);
  if v_result is not null then return v_result; end if;
  if v_case.version is distinct from p_version then raise exception using errcode='PT409',message='stale_case'; end if;
  if length(btrim(coalesce(p_reason,''))) not between 1 and 1000 then
    raise exception using errcode='22023',message='invoice_cancel_reason_required'; end if;
  if not private.sales_can_cancel_invoice(p_document_id) then
    raise exception using errcode='22023',message='invoice_has_payment'; end if;
  update private.sales_documents set state='cancelled',cancelled_at=now(),cancelled_by=auth.uid(),cancel_reason=btrim(p_reason),version=version+1
    where id=p_document_id;
  -- Money already on a row stays there without a paper; a row with none closes with it.
  update private.sales_invoices i set cancelled_at=now() where i.document_id=p_document_id
    and not exists(select 1 from private.sales_allocations a where a.invoice_id=i.id);
  update private.sales_invoices set document_id=null,due_date=null where document_id=p_document_id and cancelled_at is null;
  v_result := private.sales_touch_case(v_case.id,'invoice.cancel',v_payload);
  return private.sales_remember('invoice.cancel',p_request_id,v_payload,v_result);
end $$;

create function public.sales_cancel_invoice(p_document_id uuid, p_version bigint, p_reason text, p_request_id uuid) returns jsonb
language sql set search_path='' as $$ select private.sales_cancel_invoice(p_document_id,p_version,p_reason,p_request_id) $$;
create function public.sales_issue_booking_invoice(p_case_id uuid, p_version bigint, p_due_date date, p_request_id uuid) returns jsonb
language sql set search_path='' as $$ select private.sales_issue_booking_invoice(p_case_id,p_version,p_due_date,p_request_id) $$;
create function public.sales_issue_transfer_invoice(p_case_id uuid, p_version bigint, p_due_date date, p_request_id uuid) returns jsonb
language sql set search_path='' as $$ select private.sales_issue_transfer_invoice(p_case_id,p_version,p_due_date,p_request_id) $$;

revoke all on function private.sales_transfer_rows(uuid), private.sales_validate_transfer_payment(private.sales_payment_requests), private.sales_allocate_rows(private.sales_payment_requests,uuid,bigint,text,uuid),
  private.sales_booking_invoice(uuid), private.sales_void_booking_invoice(uuid,text), private.sales_can_cancel_invoice(uuid) from public,anon,authenticated;
revoke all on function private.sales_cancel_invoice(uuid,bigint,text,uuid), public.sales_cancel_invoice(uuid,bigint,text,uuid),
  private.sales_issue_booking_invoice(uuid,bigint,date,uuid), public.sales_issue_booking_invoice(uuid,bigint,date,uuid),
  private.sales_issue_transfer_invoice(uuid,bigint,date,uuid), public.sales_issue_transfer_invoice(uuid,bigint,date,uuid) from public,anon,authenticated;
grant execute on function private.sales_cancel_invoice(uuid,bigint,text,uuid), public.sales_cancel_invoice(uuid,bigint,text,uuid),
  private.sales_issue_booking_invoice(uuid,bigint,date,uuid), public.sales_issue_booking_invoice(uuid,bigint,date,uuid),
  private.sales_issue_transfer_invoice(uuid,bigint,date,uuid), public.sales_issue_transfer_invoice(uuid,bigint,date,uuid) to authenticated;

-- Patched in place, as in 20261102175102.
create function pg_temp.patch(p_function regproc, p_old text, p_new text) returns void language plpgsql as $$
declare v_definition text := pg_get_functiondef(p_function);
begin
  if (length(v_definition)-length(replace(v_definition,p_old,'')))/length(p_old)<>1 then
    raise exception 'Unexpected definition of %',p_function; end if;
  execute replace(v_definition,p_old,p_new);
end $$;

select pg_temp.patch('private.sales_prepare_payment','''is_down'',''instalment_id'')','''is_down'',''is_transfer'',''clears_first'',''instalment_id'')');
select pg_temp.patch('private.sales_prepare_payment','  if nullif(p_input->>''instalment_id'','''') is not null then',
'  v_row.is_transfer := coalesce((p_input->>''is_transfer'')::boolean,false);
  v_row.clears_first := nullif(p_input->>''clears_first'','''');
  if nullif(p_input->>''instalment_id'','''') is not null then');
select pg_temp.patch('private.sales_prepare_payment','proof_path,is_down,created_by)','proof_path,is_down,is_transfer,clears_first,created_by)');
select pg_temp.patch('private.sales_prepare_payment','v_row.is_down,auth.uid())','v_row.is_down,v_row.is_transfer,v_row.clears_first,auth.uid())');

select pg_temp.patch('private.sales_validate_payment','(p_request.invoice_id is not null or coalesce(p_request.is_down,false)) then',
'(p_request.invoice_id is not null or coalesce(p_request.is_down,false) or coalesce(p_request.is_transfer,false))
    or p_request.clears_first not in (''house'',''charges'') or (p_request.clears_first is not null and not coalesce(p_request.is_transfer,false)) then');
select pg_temp.patch('private.sales_validate_payment','  if p_request.kind=''instalment'' then','  if p_request.is_transfer then
    perform private.sales_validate_transfer_payment(p_request);
    return;
  end if;
  if p_request.kind=''instalment'' then');

select pg_temp.patch('private.sales_confirm_payment','  if v_request.is_down then
    perform private.sales_allocate_down(v_case.id,v_payment.id,v_payment.amount_cents,''confirmation'',v_payment.id);',
'  if v_request.is_down or v_request.is_transfer then
    perform private.sales_allocate_rows(v_request,v_payment.id,v_payment.amount_cents,''confirmation'',v_payment.id);');

select pg_temp.patch('private.sales_correct_payment_before_design_billing','proof_path,state,is_down,created_by)','proof_path,state,is_down,is_transfer,clears_first,created_by)');
select pg_temp.patch('private.sales_correct_payment_before_design_billing','v_request.is_down,auth.uid())','v_request.is_down,v_request.is_transfer,v_request.clears_first,auth.uid())');

select pg_temp.patch('private.sales_agreement_detail','private.sales_can_cancel_invoice(i.id)','private.sales_can_cancel_invoice(i.document_id)');
select pg_temp.patch('private.sales_financial_detail_before_design_billing','''description'',description,''proof_path'',proof_path)
    order by created_at,id),''[]'') into v_pending','''description'',description,''proof_path'',proof_path,''is_transfer'',is_transfer,''clears_first'',clears_first)
    order by created_at,id),''[]'') into v_pending');
select pg_temp.patch('private.sales_reservation_detail','''booking_received_cents'',','''booking_invoice'',(select jsonb_build_object(''document_id'',b.document_id,''number'',b.number,''due_date'',b.due_date,
      ''outstanding_cents'',b.outstanding_cents::text,''can_cancel'',private.sales_can_cancel_invoice(b.document_id)) from private.sales_booking_invoice(p_case_id) b),
    ''booking_received_cents'',');

-- What a transfer-day receipt paid for. The rows it covered carry its payment, so a replacement shows its own spread.
select pg_temp.patch('private.sales_document_detail','v_plot text;','v_plot text; v_lines jsonb;');
select pg_temp.patch('private.sales_document_detail','  if v_doc.kind in (''receipt'',''invoice'') then','  if v_doc.kind=''receipt'' then
    select jsonb_agg(jsonb_build_object(''label'',s.label,''amount_cents'',a.amount_cents::text) order by s.position) into v_lines
      from private.sales_payments p join private.sales_payment_requests r on r.id=p.request_id and r.is_transfer
      join private.sales_allocations a on a.source_id=p.id and a.source_kind in (''confirmation'',''correction'') and a.amount_cents>0
      join private.sales_invoices i on i.id=a.invoice_id join private.sales_instalments s on s.id=i.instalment_id
      where p.id=(v_doc.payload->>''payment_id'')::uuid;
  end if;
  if v_doc.kind in (''receipt'',''invoice'') then');
select pg_temp.patch('private.sales_document_detail','''plot'',v_plot)','''plot'',v_plot,''lines'',v_lines)');

-- A booking invoice stands on its reservation contract.
select pg_temp.patch('private.sales_confirm_reservation','  v_result := private.sales_touch_case(','  perform private.sales_void_booking_invoice(p_case_id,''ทำสัญญาจองใหม่ ''||v_doc.number);
  v_result := private.sales_touch_case(');
select pg_temp.patch('private.sales_change_reserved_unit','  v_result := private.sales_touch_case(','  perform private.sales_void_booking_invoice(p_case_id,''เปลี่ยนแปลงที่จอง'');
  v_result := private.sales_touch_case(');
select pg_temp.patch('private.sales_close_case','  update private.sales_cases set status=''cancelled'' where id=p_case_id;','  perform private.sales_void_booking_invoice(p_case_id,left(btrim(p_reason),1000));
  update private.sales_cases set status=''cancelled'' where id=p_case_id;');

-- One paper is one line in the due list, however many rows it covers.
select pg_temp.patch('private.sales_dashboard_overview','    select i.id,c.id case_id,c.code,c.customer,c.brand,s.label,i.due_date,
      (b.balance->>''outstanding_cents'')::numeric outstanding,''contract'' group_key,i.document_id
    from cases c join private.sales_invoices i','    select min(i.id::text)::uuid id,c.id case_id,c.code,c.customer,c.brand,case when count(*)>1 then ''ยอดชำระวันโอน'' else min(s.label) end label,min(i.due_date) due_date,
      sum((b.balance->>''outstanding_cents'')::numeric) outstanding,''contract'' group_key,i.document_id
    from cases c join private.sales_invoices i');
select pg_temp.patch('private.sales_dashboard_overview','      and (b.balance->>''is_active'')::boolean and (b.balance->>''outstanding_cents'')::numeric>0
','      and (b.balance->>''is_active'')::boolean and (b.balance->>''outstanding_cents'')::numeric>0
    group by c.id,c.code,c.customer,c.brand,i.document_id
');
select pg_temp.patch('private.sales_dashboard_overview','      and i.amount_cents>p.received
  )','      and i.amount_cents>p.received
    union all
    select b.document_id,c.id,c.code,c.customer,c.brand,''เงินจอง'',b.due_date,b.outstanding_cents,''contract'',b.document_id
    from cases c cross join lateral private.sales_booking_invoice(c.id) b
    where c.status=''reserved'' and b.due_date<=v_today+7 and b.outstanding_cents>0
  )');

commit;
