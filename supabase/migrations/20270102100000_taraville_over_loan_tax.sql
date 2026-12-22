begin;
-- A buyer whose loan is above the real purchase price pays the tax on that excess (4.3%), as a transfer row of its own.
-- The app works the tax out and Staff may type over it, so both amounts are stored as entered and neither is recomputed here.
-- Both default to none, so a caller that does not send them keeps working. The rest is the 20261227100000 definition.
drop function public.sales_set_transfer_amount(uuid,bigint,text,text,text,text,uuid,text,text);
drop function private.sales_set_transfer_amount(uuid,bigint,text,text,text,text,uuid,text,text);
CREATE FUNCTION private.sales_set_transfer_amount(p_case_id uuid, p_version bigint, p_transfer_fee_cents text, p_meter_cents text, p_freebies_difference_cents text, p_note text, p_request_id uuid, p_mortgage_fee_cents text DEFAULT '', p_appraisal_cents text DEFAULT '', p_over_loan_cents text DEFAULT '', p_over_loan_tax_cents text DEFAULT '')
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_case private.sales_cases; v_balance private.sales_instalments; v_old private.sales_documents; v_fee bigint; v_meter bigint; v_mortgage bigint; v_appraisal bigint; v_over bigint; v_tax bigint;
  v_diff bigint; v_price bigint; v_top integer; v_house bigint; v_doc private.sales_documents; v_result jsonb;
  v_payload jsonb := jsonb_build_object('case',p_case_id,'version',p_version,'fee',p_transfer_fee_cents,'meter',p_meter_cents,
    'difference',p_freebies_difference_cents,'note',p_note,'mortgage',p_mortgage_fee_cents,'appraisal',p_appraisal_cents,
    'over_loan',p_over_loan_cents,'over_loan_tax',p_over_loan_tax_cents);
begin
  v_case := private.sales_lock_case(p_case_id,'contract.amend');
  v_result := private.sales_replay('transfer.amount',p_request_id,v_payload);
  if v_result is not null then return v_result; end if;
  if v_case.version is distinct from p_version then raise exception using errcode='PT409',message='stale_case'; end if;
  if v_case.brand<>'TARAVILLE' or v_case.status<>'contracted' or v_case.transfer_date is not null then
    raise exception using errcode='22023',message='transfer_amount_unavailable';
  end if;
  v_fee := private.sales_money(coalesce(nullif(btrim(p_transfer_fee_cents),''),'0'));
  v_meter := private.sales_money(coalesce(nullif(btrim(p_meter_cents),''),'0'));
  v_mortgage := private.sales_money(coalesce(nullif(btrim(p_mortgage_fee_cents),''),'0'));
  v_appraisal := private.sales_money(coalesce(nullif(btrim(p_appraisal_cents),''),'0'));
  v_over := private.sales_money(coalesce(nullif(btrim(p_over_loan_cents),''),'0'));
  v_tax := private.sales_money(coalesce(nullif(btrim(p_over_loan_tax_cents),''),'0'));
  if coalesce(btrim(p_freebies_difference_cents),'') !~ '^-?\d{1,15}$' or length(coalesce(p_note,''))>1000 then
    raise exception using errcode='22023',message='invalid_transfer_amount';
  end if;
  v_diff := p_freebies_difference_cents::bigint;
  v_balance := private.sales_balance_row(p_case_id);
  if v_balance.id is null or exists(select 1 from private.sales_invoices i join private.sales_instalments s on s.id=i.instalment_id
    where i.case_id=p_case_id and i.cancelled_at is null and s.is_active and (s.id=v_balance.id or s.charge_kind='transfer')) then
    raise exception using errcode='22023',message='balance_already_billed';
  end if;
  select * into v_old from private.sales_documents where case_id=p_case_id and kind='settlement' and state='issued';
  if found then
    v_balance.gross_cents := v_balance.gross_cents-(v_old.payload->>'freebies_difference_cents')::bigint;
    v_case.net_price_cents := v_case.net_price_cents-(v_old.payload->>'freebies_difference_cents')::bigint;
    update private.sales_instalments set is_active=false where case_id=p_case_id and is_active and charge_kind='transfer';
    update private.sales_documents set state='cancelled',cancelled_by=auth.uid(),cancelled_at=now(),cancel_reason='คิดยอดวันโอนใหม่',
      version=version+1 where id=v_old.id;
  end if;
  if v_fee is null or v_meter is null or v_mortgage is null or v_appraisal is null or v_over is null or v_tax is null or v_balance.gross_cents+v_diff<v_balance.credit_cents then
    raise exception using errcode='22023',message='invalid_transfer_amount';
  end if;
  select max(position) into v_top from private.sales_instalments where contract_id=v_balance.contract_id;
  if v_top>95 then raise exception using errcode='22023',message='invalid_transfer_amount'; end if;
  update private.sales_instalments set gross_cents=v_balance.gross_cents+v_diff where id=v_balance.id;
  insert into private.sales_instalments(case_id,contract_id,position,label,gross_cents,needs_acceptance,charge_kind)
    select p_case_id,v_balance.contract_id,v_top+n,label,amount,false,'transfer'
    from (values(1,'ค่าโอนกรรมสิทธิ์',v_fee),(2,'ค่ามิเตอร์น้ำและไฟฟ้า',v_meter),(3,'ค่าจดจำนอง',v_mortgage),(4,'ค่าประเมิน',v_appraisal),(5,'ภาษีส่วนต่าง',v_tax)) charge(n,label,amount) where amount>0;
  v_price := v_case.net_price_cents+v_diff;
  update private.sales_cases set list_price_cents=v_price,promotion_price_cents=null,discount_cents=0 where id=p_case_id;
  select coalesce(sum(case when i.id is null then s.gross_cents-s.credit_cents
    else (private.sales_invoice_totals(i.id)->>'outstanding_cents')::bigint end),0) into v_house
    from private.sales_instalments s left join private.sales_invoices i on i.instalment_id=s.id and i.cancelled_at is null
    where s.case_id=p_case_id and s.is_active and s.charge_kind='house';
  v_doc := private.sales_new_document(p_case_id,'settlement','issued',jsonb_build_object(
    'house_price_cents',v_price::text,'house_outstanding_cents',v_house::text,
    'transfer_fee_cents',v_fee::text,'meter_cents',v_meter::text,'mortgage_fee_cents',v_mortgage::text,'appraisal_cents',v_appraisal::text,
    'over_loan_cents',v_over::text,'over_loan_tax_cents',v_tax::text,'freebies_difference_cents',v_diff::text,
    'total_due_cents',(v_house+v_fee+v_meter+v_mortgage+v_appraisal+v_tax)::text,'note',coalesce(btrim(p_note),''),
    'contract_number',(select number from private.sales_documents where id=v_balance.contract_id))
    || (select jsonb_build_object('development',d.name,'plot',u.code,'model',u.details->>'model')
      from private.sales_units u join private.sales_developments d on d.id=u.development_id where u.id=v_case.unit_id));
  v_result := private.sales_touch_case(p_case_id,'transfer.amount',jsonb_build_object('document_id',v_doc.id))
    || jsonb_build_object('document_id',v_doc.id);
  return private.sales_remember('transfer.amount',p_request_id,v_payload,v_result);
end $function$;

create function public.sales_set_transfer_amount(p_case_id uuid,p_version bigint,p_transfer_fee_cents text,p_meter_cents text,
  p_freebies_difference_cents text,p_note text,p_request_id uuid,p_mortgage_fee_cents text default '',p_appraisal_cents text default '',
  p_over_loan_cents text default '',p_over_loan_tax_cents text default '')
returns jsonb language sql security invoker set search_path='' as $$
  select private.sales_set_transfer_amount(p_case_id,p_version,p_transfer_fee_cents,p_meter_cents,p_freebies_difference_cents,p_note,p_request_id,
    p_mortgage_fee_cents,p_appraisal_cents,p_over_loan_cents,p_over_loan_tax_cents)
$$;
revoke all on function private.sales_set_transfer_amount(uuid,bigint,text,text,text,text,uuid,text,text,text,text),public.sales_set_transfer_amount(uuid,bigint,text,text,text,text,uuid,text,text,text,text) from public,anon,authenticated;
grant execute on function private.sales_set_transfer_amount(uuid,bigint,text,text,text,text,uuid,text,text,text,text),public.sales_set_transfer_amount(uuid,bigint,text,text,text,text,uuid,text,text,text,text) to authenticated;
notify pgrst, 'reload schema';

commit;
