begin;

-- ADR 0091: Taraville money can be received before any invoice, in one action, and an invoice issued by mistake can be cancelled.

-- The amount to collect for one instalment, opened when money first comes in for it. Down payments go through the plan (ADR 0090).
create function private.sales_open_receivable(p_case_id uuid, p_instalment_id uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare v_case private.sales_cases; v_inst private.sales_instalments; v_id uuid;
begin
  select * into v_case from private.sales_cases where id=p_case_id;
  select * into v_inst from private.sales_instalments where id=p_instalment_id and case_id=p_case_id for update;
  if not found or v_case.brand<>'TARAVILLE' or not v_inst.is_active or v_inst.label like 'เงินดาวน์%' then
    raise exception using errcode='22023',message='instalment_unavailable'; end if;
  select id into v_id from private.sales_invoices where instalment_id=v_inst.id and cancelled_at is null;
  if found then return v_id; end if;
  if v_case.status<>'contracted' or not exists(select 1 from private.sales_documents where id=v_inst.contract_id and state='signed') then
    raise exception using errcode='22023',message='signed_contract_required'; end if;
  if v_inst.needs_acceptance and v_inst.accepted_at is null then
    raise exception using errcode='22023',message='customer_acceptance_required'; end if;
  insert into private.sales_invoices(case_id,instalment_id,gross_cents,credit_cents)
    values(p_case_id,v_inst.id,v_inst.gross_cents,v_inst.credit_cents) returning id into v_id;
  return v_id;
end $$;

-- Only money received after the paper was issued ties it down; what came in before is stated on it as received_cents.
create function private.sales_can_cancel_invoice(p_invoice_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from private.sales_invoices i join private.sales_cases c on c.id=i.case_id join private.sales_documents d on d.id=i.document_id
    where i.id=p_invoice_id and i.cancelled_at is null and d.state='issued' and c.brand='TARAVILLE' and c.status='contracted'
      and not exists(select 1 from private.sales_payment_requests r where r.invoice_id=i.id and r.state='pending')
      and (select coalesce(sum(a.amount_cents),0) from private.sales_allocations a where a.invoice_id=i.id)<=coalesce((d.payload->>'received_cents')::bigint,0))
$$;

create function private.sales_cancel_invoice(p_invoice_id uuid, p_version bigint, p_reason text, p_request_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_invoice private.sales_invoices; v_case private.sales_cases; v_result jsonb;
  v_payload jsonb := jsonb_build_object('invoice',p_invoice_id,'version',p_version,'reason',p_reason);
begin
  select * into v_invoice from private.sales_invoices where id=p_invoice_id;
  v_case := private.sales_lock_case(v_invoice.case_id,'billing.issue');
  v_result := private.sales_replay('invoice.cancel',p_request_id,v_payload);
  if v_result is not null then return v_result; end if;
  if v_case.version is distinct from p_version then raise exception using errcode='PT409',message='stale_case'; end if;
  if length(btrim(coalesce(p_reason,''))) not between 1 and 1000 then
    raise exception using errcode='22023',message='invoice_cancel_reason_required'; end if;
  if not private.sales_can_cancel_invoice(p_invoice_id) then
    raise exception using errcode='22023',message='invoice_has_payment'; end if;
  select * into v_invoice from private.sales_invoices where id=p_invoice_id for update;
  update private.sales_documents set state='cancelled',cancelled_at=now(),cancelled_by=auth.uid(),cancel_reason=btrim(p_reason),version=version+1
    where id=v_invoice.document_id;
  -- Money already on the row stays there without a paper.
  if exists(select 1 from private.sales_allocations where invoice_id=p_invoice_id) then
    update private.sales_invoices set document_id=null,due_date=null where id=p_invoice_id;
  else
    update private.sales_invoices set cancelled_at=now() where id=p_invoice_id;
  end if;
  v_result := private.sales_touch_case(v_case.id,'invoice.cancel',v_payload||jsonb_build_object('document_id',v_invoice.document_id));
  return private.sales_remember('invoice.cancel',p_request_id,v_payload,v_result);
end $$;

-- Preparing and confirming in one transaction, for someone allowed to do both. Every rule of the two steps still applies.
create function private.sales_receive_payment(p_case_id uuid, p_version bigint, p_input jsonb, p_funds_confirmed boolean, p_request_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_case private.sales_cases; v_result jsonb;
  v_payload jsonb := jsonb_build_object('case',p_case_id,'version',p_version,'input',p_input,'funds_confirmed',p_funds_confirmed);
begin
  v_case := private.sales_lock_case(p_case_id,'financial.prepare');
  perform private.sales_require('financial.confirm',p_case_id);
  perform private.sales_require('receipt.issue',p_case_id);
  v_result := private.sales_replay('payment.receive',p_request_id,v_payload);
  if v_result is not null then return v_result; end if;
  if v_case.brand<>'TARAVILLE' then raise exception using errcode='22023',message='invalid_payment'; end if;
  v_result := private.sales_prepare_payment(p_case_id,p_version,p_input,gen_random_uuid());
  v_result := private.sales_confirm_payment((v_result->>'payment_request_id')::uuid,(v_result->>'version')::bigint,p_funds_confirmed,gen_random_uuid());
  return private.sales_remember('payment.receive',p_request_id,v_payload,v_result);
end $$;

create function public.sales_cancel_invoice(p_invoice_id uuid, p_version bigint, p_reason text, p_request_id uuid) returns jsonb
language sql set search_path='' as $$ select private.sales_cancel_invoice(p_invoice_id,p_version,p_reason,p_request_id) $$;
create function public.sales_receive_payment(p_case_id uuid, p_version bigint, p_input jsonb, p_funds_confirmed boolean, p_request_id uuid) returns jsonb
language sql set search_path='' as $$ select private.sales_receive_payment(p_case_id,p_version,p_input,p_funds_confirmed,p_request_id) $$;

revoke all on function private.sales_open_receivable(uuid,uuid), private.sales_can_cancel_invoice(uuid) from public,anon,authenticated;
revoke all on function private.sales_cancel_invoice(uuid,bigint,text,uuid), public.sales_cancel_invoice(uuid,bigint,text,uuid),
  private.sales_receive_payment(uuid,bigint,jsonb,boolean,uuid), public.sales_receive_payment(uuid,bigint,jsonb,boolean,uuid) from public,anon,authenticated;
grant execute on function private.sales_cancel_invoice(uuid,bigint,text,uuid), public.sales_cancel_invoice(uuid,bigint,text,uuid),
  private.sales_receive_payment(uuid,bigint,jsonb,boolean,uuid), public.sales_receive_payment(uuid,bigint,jsonb,boolean,uuid) to authenticated;

-- Patched in place, as in 20261102175102.
do $$
declare v_definition text; v_old text;
begin
  v_definition := pg_get_functiondef('private.sales_prepare_payment(uuid,bigint,jsonb,uuid)'::regprocedure);
  v_old := '''proof_path'',''is_down'')';
  if position(v_old in v_definition)=0 then raise exception 'Unexpected prepare payment definition'; end if;
  v_definition := replace(v_definition,v_old,'''proof_path'',''is_down'',''instalment_id'')');
  v_old := '  perform private.sales_validate_payment(v_row);';
  if position(v_old in v_definition)=0 then raise exception 'Unexpected prepare payment definition'; end if;
  execute replace(v_definition,v_old,'  if nullif(p_input->>''instalment_id'','''') is not null then
    if v_row.invoice_id is not null or v_row.is_down then raise exception using errcode=''22023'',message=''invalid_payment''; end if;
    v_row.invoice_id := private.sales_open_receivable(p_case_id,(p_input->>''instalment_id'')::uuid);
  end if;
'||v_old);

  v_definition := pg_get_functiondef('private.sales_reject_pending_payment'::regproc);
  v_old := '  v_result := private.sales_touch_case(v_case.id,''payment.reject'',v_payload);';
  if position(v_old in v_definition)=0 then raise exception 'Unexpected reject payment definition'; end if;
  execute replace(v_definition,v_old,'  -- A row opened only for this money closes again, so it cannot lock the balance.
  update private.sales_invoices i set cancelled_at=now() where i.id=v_payment.invoice_id and i.document_id is null and i.cancelled_at is null
    and not exists(select 1 from private.sales_allocations a where a.invoice_id=i.id)
    and not exists(select 1 from private.sales_payment_requests r where r.invoice_id=i.id and r.state=''pending'');
'||v_old);

  v_definition := pg_get_functiondef('private.sales_agreement_detail(uuid)'::regprocedure);
  v_old := '''invoice_document_id'',i.document_id,';
  if position(v_old in v_definition)=0 then raise exception 'Unexpected agreement detail definition'; end if;
  execute replace(v_definition,v_old,v_old||'''can_cancel_invoice'',private.sales_can_cancel_invoice(i.id),');
end $$;

commit;
