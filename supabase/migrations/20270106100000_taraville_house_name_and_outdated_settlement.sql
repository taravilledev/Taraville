begin;

-- The house a paper is for, in words: the linked house plan's name, because a linked plot keeps only the plan's code in its
-- details, else the text typed on the sale (or on the plot, for a plot the sale has since left).
create function private.sales_house_name(p_case_id uuid, p_unit_id uuid) returns text
language sql stable security definer set search_path='' as $$
  select coalesce(m.name, nullif(btrim(case when c.unit_id=p_unit_id then c.details->>'model' else u.details->>'model' end),''))
    from private.sales_cases c left join private.sales_units u on u.id=p_unit_id
    left join private.sales_house_models m on m.id=u.house_model_id where c.id=p_case_id
$$;
revoke all on function private.sales_house_name(uuid,uuid) from public,anon,authenticated;

-- A transfer statement prints what was left on the house that day. Money for an earlier instalment that came in, or was corrected
-- or refunded, after it makes that figure wrong; money paid on the balance itself does not, since the statement asked for it.
create function private.sales_settlement_outdated(p_document_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select coalesce(sum(a.amount_cents),0)<>0 from private.sales_documents d
    join private.sales_allocations a on a.case_id=d.case_id and a.created_at>d.created_at
    join private.sales_invoices i on i.id=a.invoice_id join private.sales_instalments s on s.id=i.instalment_id
    where d.id=p_document_id and s.charge_kind='house' and s.label<>'ยอดคงเหลือ'
$$;
revoke all on function private.sales_settlement_outdated(uuid) from public,anon,authenticated;

-- Change from the live definition: receipts and invoices also return the house name, and a transfer statement says if it is outdated.
create or replace function private.sales_document_detail(p_document_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_doc private.sales_documents; v_adjustments jsonb := '[]'; v_plot text; v_unit uuid; v_house text; v_lines jsonb;
begin
  select * into v_doc from private.sales_documents where id=p_document_id;
  if not found then raise exception using errcode='42501',message='document_unavailable'; end if;
  perform private.sales_require('financial.view',v_doc.case_id);
  if v_doc.kind='invoice' then
    select coalesce(jsonb_agg(jsonb_build_object('document_id',d.id,'number',d.number,
      'amount_cents',a.amount_cents::text) order by d.revision,a.id),'[]') into v_adjustments
      from private.sales_invoices i join private.sales_invoice_adjustments a on a.invoice_id=i.id
      join private.sales_documents d on d.id=a.agreement_id where i.document_id=v_doc.id and a.created_at>v_doc.created_at;
  end if;
  if v_doc.kind='receipt' then
    select jsonb_agg(jsonb_build_object('label',s.label,'amount_cents',a.amount_cents::text) order by s.position) into v_lines
      from private.sales_payments p join private.sales_payment_requests r on r.id=p.request_id and r.is_transfer
      join private.sales_allocations a on a.source_id=p.id and a.source_kind in ('confirmation','correction') and a.amount_cents>0
      join private.sales_invoices i on i.id=a.invoice_id join private.sales_instalments s on s.id=i.instalment_id
      where p.id=(v_doc.payload->>'payment_id')::uuid;
  end if;
  if v_doc.kind in ('receipt','invoice') then
    select coalesce(
      (select r.unit_id from private.sales_reservations r where r.case_id=c.id and r.confirmed_at<=v_doc.created_at
        order by r.confirmed_at desc limit 1),
      (select r.unit_id from private.sales_reservations r where r.case_id=c.id order by r.confirmed_at limit 1),
      c.unit_id) into v_unit from private.sales_cases c where c.id=v_doc.case_id;
    v_plot := private.sales_plot_label(v_unit); v_house := private.sales_house_name(v_doc.case_id,v_unit);
  end if;
  return jsonb_build_object('id',v_doc.id,'case_id',v_doc.case_id,'kind',v_doc.kind,'number',v_doc.number,
    'revision',v_doc.revision,'state',v_doc.state,'document_date',v_doc.document_date,'payload',v_doc.payload,
    'customer_snapshot',v_doc.customer_snapshot,'issuer_snapshot',v_doc.issuer_snapshot,'evidence_path',v_doc.evidence_path,
    'cancelled_at',v_doc.cancelled_at,'cancel_reason',v_doc.cancel_reason,'adjustments',v_adjustments,'plot',v_plot,'house_name',v_house,
    'is_outdated',v_doc.kind='settlement' and v_doc.state='issued' and private.sales_settlement_outdated(v_doc.id),'lines',v_lines);
end $function$;

-- Change from the live definition: the same two facts for the case page and its forms.
create or replace function private.sales_financial_detail(p_case_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_result jsonb; v_bills jsonb; v_legacy numeric; v_has_legacy boolean;
begin
  v_result := private.sales_financial_detail_before_design_billing(p_case_id);
  select coalesce(jsonb_agg(jsonb_build_object('id',b.id,'position',b.position,'label',b.label,'amount_cents',b.amount_cents::text,
    'due_date',b.due_date,'document_id',b.document_id,'state',case when b.cancelled_at is null then 'issued' else 'cancelled' end,
    'pending_id',(select r.id from private.sales_payment_requests r where r.design_invoice_id=b.id and r.state='pending'),
    'pending_cents',coalesce((select r.amount_cents::text from private.sales_payment_requests r where r.design_invoice_id=b.id and r.state='pending'),'0'),
    'has_confirmed_payment',exists(select 1 from private.sales_payment_requests r where r.design_invoice_id=b.id and r.state='confirmed'),
    'receipt_document_id',(select rec.document_id from private.sales_payment_requests r join private.sales_payments p on p.request_id=r.id
      join private.sales_receipts rec on rec.root_payment_id=coalesce(p.root_id,p.id) where r.design_invoice_id=b.id and rec.is_active
      order by rec.id desc limit 1),
    'received_cents',coalesce((select sum(p.amount_cents-(private.sales_payment_totals(coalesce(p.root_id,p.id))->>'refunded_cents')::numeric)::text
      from private.sales_payment_requests r join private.sales_payments p on p.request_id=r.id where r.design_invoice_id=b.id and p.voided_at is null),'0'))
    order by b.created_at,b.id),'[]'::jsonb) into v_bills from private.sales_design_invoices b where b.case_id=p_case_id;
  select coalesce(sum(p.amount_cents-(private.sales_payment_totals(coalesce(p.root_id,p.id))->>'refunded_cents')::numeric),0)
    into v_legacy from private.sales_payments p join private.sales_payment_requests r on r.id=p.request_id
    where p.case_id=p_case_id and p.kind='design_fee' and r.design_invoice_id is null and p.voided_at is null;
  select exists(select 1 from private.sales_payments p join private.sales_payment_requests r on r.id=p.request_id
    where p.case_id=p_case_id and p.kind='design_fee' and r.design_invoice_id is null) into v_has_legacy;
  return v_result || jsonb_build_object(
    'plot',(select private.sales_plot_label(c.unit_id) from private.sales_cases c where c.id=p_case_id),
    'house_name',(select private.sales_house_name(c.id,c.unit_id) from private.sales_cases c where c.id=p_case_id),
    'settlement_outdated',exists(select 1 from private.sales_documents d where d.case_id=p_case_id and d.kind='settlement' and d.state='issued'
      and private.sales_settlement_outdated(d.id)),
    'issuer',(select jsonb_build_object('legal_name',i.legal_name,'address',i.address,'tax_id',i.tax_id,'contact',i.contact)
      from private.sales_issuers i join private.sales_cases c on c.brand=i.brand where c.id=p_case_id),
    'design_bills',v_bills,'design_legacy_received_cents',v_legacy::text,'design_legacy_has_payments',v_has_legacy,
    'can_change_design',(v_result->>'can_change_design')::boolean
      and not exists(select 1 from private.sales_design_invoices where case_id=p_case_id and cancelled_at is null)
      and not exists(select 1 from private.sales_payment_requests where case_id=p_case_id and kind='design_fee' and state='pending'));
end $function$;

commit;
