begin;

-- "D18(999/63)": plot code, then the house number when it is known.
create function private.sales_plot_label(p_unit_id uuid) returns text
language sql stable security definer set search_path='' as $$
  select u.code || coalesce('(' || nullif(btrim(u.details->>'house_no'),'') || ')','') from private.sales_units u where u.id=p_unit_id
$$;
revoke all on function private.sales_plot_label(uuid) from public,anon,authenticated;

-- Change from 20261103025859: a receipt or invoice also returns the plot the case held when it was issued.
-- shortcut: the plot label is read live, so renaming a plot changes old documents; snapshot it in the payload if plots get renamed.
create or replace function private.sales_document_detail(p_document_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_doc private.sales_documents; v_adjustments jsonb := '[]'; v_plot text;
begin
  select * into v_doc from private.sales_documents where id=p_document_id;
  if not found then raise exception using errcode='42501',message='document_unavailable'; end if;
  perform private.sales_require('financial.view',v_doc.case_id);
  if v_doc.kind='invoice' then
    select coalesce(jsonb_agg(jsonb_build_object('document_id',d.id,'number',d.number,
      'amount_cents',a.amount_cents::text) order by d.revision,a.id),'[]') into v_adjustments
      from private.sales_invoices i join private.sales_invoice_adjustments a on a.invoice_id=i.id
      join private.sales_documents d on d.id=a.agreement_id where i.document_id=v_doc.id;
  end if;
  if v_doc.kind in ('receipt','invoice') then
    select private.sales_plot_label(coalesce(
      (select r.unit_id from private.sales_reservations r where r.case_id=c.id and r.confirmed_at<=v_doc.created_at
        order by r.confirmed_at desc limit 1),
      (select r.unit_id from private.sales_reservations r where r.case_id=c.id order by r.confirmed_at limit 1),
      c.unit_id)) into v_plot from private.sales_cases c where c.id=v_doc.case_id;
  end if;
  return jsonb_build_object('id',v_doc.id,'case_id',v_doc.case_id,'kind',v_doc.kind,'number',v_doc.number,
    'revision',v_doc.revision,'state',v_doc.state,'document_date',v_doc.document_date,'payload',v_doc.payload,
    'customer_snapshot',v_doc.customer_snapshot,'issuer_snapshot',v_doc.issuer_snapshot,'evidence_path',v_doc.evidence_path,
    'cancelled_at',v_doc.cancelled_at,'cancel_reason',v_doc.cancel_reason,'adjustments',v_adjustments,'plot',v_plot);
end $$;

-- Change from 20261108173945: also returns the current plot and issuer so a preview matches the issued paper.
create or replace function private.sales_financial_detail(p_case_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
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
    'issuer',(select jsonb_build_object('legal_name',i.legal_name,'address',i.address,'tax_id',i.tax_id,'contact',i.contact)
      from private.sales_issuers i join private.sales_cases c on c.brand=i.brand where c.id=p_case_id),
    'design_bills',v_bills,'design_legacy_received_cents',v_legacy::text,'design_legacy_has_payments',v_has_legacy,
    'can_change_design',(v_result->>'can_change_design')::boolean
      and not exists(select 1 from private.sales_design_invoices where case_id=p_case_id and cancelled_at is null)
      and not exists(select 1 from private.sales_payment_requests where case_id=p_case_id and kind='design_fee' and state='pending'));
end $$;

commit;
