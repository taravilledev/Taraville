begin;

-- ADR 0091: money can be received without an invoice. A sales_invoices row is the amount to collect; its paper, number and due date
-- exist only once staff issue it.
alter table private.sales_invoices alter column document_id drop not null, alter column due_date drop not null,
  add constraint sales_invoices_paper_has_due_date check ((document_id is null)=(due_date is null));

CREATE OR REPLACE FUNCTION private.sales_invoice_totals(p_invoice_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with i as (select i.*,d.state,c.status case_status from private.sales_invoices i left join private.sales_documents d on d.id = i.document_id
    join private.sales_cases c on c.id = i.case_id where i.id = p_invoice_id),
  a as (select coalesce(sum(amount_cents),0) amount from private.sales_allocations where invoice_id = p_invoice_id),
  m as (select coalesce(sum(amount_cents),0) amount from private.sales_invoice_adjustments where invoice_id = p_invoice_id)
  select jsonb_build_object('gross_cents',i.gross_cents::text,'credit_cents',i.credit_cents::text,'adjustment_cents',m.amount::text,
    'net_cents',(i.net_cents+m.amount)::text,'allocated_cents',a.amount::text,
    'outstanding_cents',greatest(0,i.net_cents+m.amount-a.amount)::text,'overpaid_cents',greatest(0,a.amount-i.net_cents-m.amount)::text,
    'is_active',i.cancelled_at is null and coalesce(i.state,'issued') = 'issued' and i.case_status <> 'cancelled') from i,a,m
$function$;

CREATE OR REPLACE FUNCTION private.sales_allocate_down(p_case_id uuid, p_root_id uuid, p_amount bigint, p_source text, p_source_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_row record; v_left bigint := p_amount; v_part bigint; v_invoice uuid;
begin
  for v_row in select * from private.sales_down_rows(p_case_id) where outstanding_cents>0 order by "position" loop
    exit when v_left=0;
    v_invoice := v_row.invoice_id;
    if v_invoice is null then
      insert into private.sales_invoices(case_id,instalment_id,gross_cents,credit_cents)
        values(p_case_id,v_row.id,v_row.gross_cents,v_row.credit_cents) returning id into v_invoice;
    end if;
    v_part := least(v_left,v_row.outstanding_cents);
    insert into private.sales_allocations(case_id,root_payment_id,invoice_id,amount_cents,source_kind,source_id,actor_id)
      values(p_case_id,p_root_id,v_invoice,v_part,p_source,p_source_id,auth.uid());
    v_left := v_left-v_part;
  end loop;
  if v_left>0 then raise exception using errcode='22023',message='payment_exceeds_down_plan'; end if;
end $function$;

-- Issuing for a row that already took money adds the paper to that row and asks for what is left.
CREATE OR REPLACE FUNCTION private.sales_issue_invoice(p_instalment_id uuid, p_version bigint, p_due_date date, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_inst private.sales_instalments; v_case private.sales_cases; v_doc private.sales_documents; v_invoice private.sales_invoices; v_net bigint; v_received bigint := 0;
  v_result jsonb; v_payload jsonb := jsonb_build_object('instalment',p_instalment_id,'version',p_version,'due_date',p_due_date);
begin
  select * into v_inst from private.sales_instalments where id=p_instalment_id;
  v_case := private.sales_lock_case(v_inst.case_id,'billing.issue');
  v_result := private.sales_replay('invoice.issue',p_request_id,v_payload); if v_result is not null then return v_result; end if;
  if v_case.version is distinct from p_version then raise exception using errcode='PT409',message='stale_case'; end if;
  select * into v_inst from private.sales_instalments where id=p_instalment_id for update;
  if v_case.status<>'contracted' or not v_inst.is_active or p_due_date is null
    or not exists(select 1 from private.sales_documents where id=v_inst.contract_id and state='signed') then
    raise exception using errcode='22023',message='signed_contract_required'; end if;
  if v_inst.needs_acceptance and v_inst.accepted_at is null then raise exception using errcode='22023',message='customer_acceptance_required'; end if;
  if v_case.brand='BAAN_KUNAPAP' and v_inst.needs_acceptance and exists(select 1 from private.sales_documents d
    where d.id=v_inst.contract_id and d.payload->'contract_paper'->'payment_due_days'='30'::jsonb) then
    if v_inst.acceptance_date is null or v_inst.due_date is distinct from v_inst.acceptance_date+30
      or p_due_date is distinct from v_inst.acceptance_date+30 then
      raise exception using errcode='22023',message='acceptance_due_date_required'; end if;
  end if;
  v_net := v_inst.gross_cents-v_inst.credit_cents;
  select * into v_invoice from private.sales_invoices where instalment_id=v_inst.id and cancelled_at is null for update;
  if found then
    if v_invoice.document_id is not null then raise exception using errcode='PT409',message='invoice_already_issued'; end if;
    v_received := (private.sales_invoice_totals(v_invoice.id)->>'allocated_cents')::bigint;
    v_net := (private.sales_invoice_totals(v_invoice.id)->>'outstanding_cents')::bigint;
    if v_net=0 then raise exception using errcode='22023',message='nothing_to_bill'; end if;
  end if;
  v_doc := private.sales_new_document(v_case.id,'invoice','issued',jsonb_build_object('instalment_id',v_inst.id,'label',v_inst.label,
    'gross_cents',v_inst.gross_cents::text,'credit_cents',v_inst.credit_cents::text,'net_cents',v_net::text,
    'due_date',p_due_date,'credit_settled',v_inst.gross_cents=v_inst.credit_cents)
    || case when v_received>0 then jsonb_build_object('received_cents',v_received::text) else '{}'::jsonb end
    || case when v_case.brand='BAAN_KUNAPAP' and v_inst.needs_acceptance and exists(select 1 from private.sales_documents d
      where d.id=v_inst.contract_id and d.payload->'contract_paper'->'payment_due_days'='30'::jsonb)
      then jsonb_build_object('acceptance_date',v_inst.acceptance_date,'payment_due_days',30) else '{}'::jsonb end,v_inst.contract_id);
  if v_invoice.id is not null then
    update private.sales_invoices set document_id=v_doc.id,due_date=p_due_date where id=v_invoice.id returning * into v_invoice;
  else
    insert into private.sales_invoices(case_id,document_id,instalment_id,gross_cents,credit_cents,due_date)
      values(v_case.id,v_doc.id,v_inst.id,v_inst.gross_cents,v_inst.credit_cents,p_due_date) returning * into v_invoice;
  end if;
  v_result := private.sales_touch_case(v_case.id,'invoice.issue',jsonb_build_object('invoice_id',v_invoice.id,'credit_settled',v_invoice.net_cents=0))
    || jsonb_build_object('invoice_id',v_invoice.id,'document_id',v_doc.id,'credit_settled',v_invoice.net_cents=0);
  return private.sales_remember('invoice.issue',p_request_id,v_payload,v_result);
end $function$;

-- To the app an invoice is the paper: a row without one keeps its balance but reports no invoice.
do $$
declare v_definition text; v_old text := '''invoice_id'',i.id,';
begin
  v_definition := pg_get_functiondef('private.sales_agreement_detail(uuid)'::regprocedure);
  if position(v_old in v_definition)=0 then raise exception 'Unexpected agreement detail definition'; end if;
  execute replace(v_definition,v_old,'''invoice_id'',case when i.document_id is not null then i.id end,');

  -- The paper already states the amount left when it was issued, so only later adjustments belong under it.
  v_old := 'join private.sales_documents d on d.id=a.agreement_id where i.document_id=v_doc.id';
  v_definition := pg_get_functiondef('private.sales_document_detail(uuid)'::regprocedure);
  if position(v_old in v_definition)=0 then raise exception 'Unexpected document detail definition'; end if;
  execute replace(v_definition,v_old,v_old||' and a.created_at>v_doc.created_at');
end $$;

commit;
