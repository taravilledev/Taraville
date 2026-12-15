begin;

-- ADR 0087 phase 1: price summary -> reservation contract (document kind 'booking') + plot hold in one action.

-- The latest summary, only while it still matches the case's plot and price and the plot has not been changed since.
create function private.sales_current_summary(p_case_id uuid) returns setof private.sales_documents
language sql stable security definer set search_path='' as $$
  select s.* from (
    select d.* from private.sales_documents d where d.case_id=p_case_id and d.kind='summary' and d.state='issued'
    order by d.revision desc limit 1
  ) s
  join private.sales_cases c on c.id=s.case_id and c.brand='TARAVILLE' and s.payload->>'total_cents'=c.net_price_cents::text
  join private.sales_units u on u.id=c.unit_id and u.code=s.payload->>'plot'
  join private.sales_developments d on d.id=u.development_id and d.name=s.payload->>'development'
  where not exists(select 1 from private.sales_events e where e.case_id=p_case_id and e.action='reservation.change'
    and e.created_at>=s.created_at)
$$;

-- The reservation contract made from that summary. A new price, plot or summary makes it out of date.
create function private.sales_current_booking(p_case_id uuid) returns setof private.sales_documents
language sql stable security definer set search_path='' as $$
  select b.* from private.sales_documents b join private.sales_current_summary(p_case_id) s on s.id=b.parent_id
  where b.case_id=p_case_id and b.kind='booking' and b.state='issued' order by b.revision desc limit 1
$$;

create or replace function private.sales_save_booking_summary(p_case_id uuid,p_version bigint,p_input jsonb,p_request_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_case private.sales_cases;
  v_doc private.sales_documents;
  v_plot record;
  v_booking bigint;
  v_contract bigint;
  v_down bigint;
  v_result jsonb;
  v_mortgage bigint;
  v_dates jsonb;
  v_payload jsonb := jsonb_build_object('case',p_case_id,'version',p_version,'input',p_input);
begin
  v_case := private.sales_lock_case(p_case_id,'financial.prepare');
  v_result := private.sales_replay('summary.save',p_request_id,v_payload);
  if v_result is not null then return v_result; end if;
  if v_case.version is distinct from p_version then raise exception using errcode='PT409',message='stale_case'; end if;
  if v_case.brand<>'TARAVILLE' or v_case.status not in ('draft','reserved') or v_case.net_price_cents is null
    or jsonb_typeof(p_input) is distinct from 'object'
    or length(btrim(coalesce(v_case.customer_snapshot->>'full_name','')))=0 then
    raise exception using errcode='22023',message='summary_unavailable';
  end if;
  if p_input->>'payment_method' is null or p_input->>'payment_method' not in ('cash','loan') then
    raise exception using errcode='22023',message='payment_method_required';
  end if;
  v_mortgage := private.sales_money(nullif(p_input->>'mortgage_cents',''));
  v_dates := jsonb_build_object(
    'booking_date',nullif(p_input->>'booking_date','')::date,
    'contract_date',nullif(p_input->>'contract_date','')::date,
    'down_date',nullif(p_input->>'down_date','')::date);
  v_booking := private.sales_money(nullif(p_input->>'booking_cents',''));
  v_contract := private.sales_money(nullif(p_input->>'contract_cents',''));
  v_down := private.sales_money(nullif(p_input->>'down_cents',''));
  if (p_input->>'payment_method'='cash' and v_mortgage is not null)
    or coalesce(v_booking,0)::numeric+coalesce(v_contract,0)+coalesce(v_down,0)>v_case.net_price_cents
    or length(coalesce(p_input->>'conditions',''))>5000 or length(coalesce(p_input->>'freebies',''))>5000 then
    raise exception using errcode='22023',message='invalid_summary_terms';
  end if;
  select u.code,d.name into strict v_plot from private.sales_units u
    join private.sales_developments d on d.id=u.development_id where u.id=v_case.unit_id;
  v_doc := private.sales_new_document(p_case_id,'summary','issued',jsonb_build_object(
    'development',v_plot.name,'plot',v_plot.code,'details',v_case.details,
    'list_cents',v_case.list_price_cents::text,'promotion_cents',v_case.promotion_price_cents::text,
    'discount_cents',v_case.discount_cents::text,'total_cents',v_case.net_price_cents::text,
    'booking_cents',v_booking::text,'contract_cents',v_contract::text,'down_cents',v_down::text,
    'balance_cents',(v_case.net_price_cents-coalesce(v_booking,0)-coalesce(v_contract,0)-coalesce(v_down,0))::text,
    'conditions',coalesce(p_input->>'conditions',''),'freebies',coalesce(p_input->>'freebies',''),'mortgage_cents',v_mortgage::text,
    'payment_method',p_input->>'payment_method') || v_dates);
  v_result := private.sales_touch_case(p_case_id,'summary.save',jsonb_build_object('document_id',v_doc.id))
    || jsonb_build_object('document_id',v_doc.id);
  return private.sales_remember('summary.save',p_request_id,v_payload,v_result);
end $$;

-- The parameters change, so the old signature is dropped. A reserved case may repeat this only to replace an out-of-date contract.
drop function public.sales_confirm_reservation(uuid,bigint,uuid);
drop function private.sales_confirm_reservation(uuid,bigint,uuid);
create function private.sales_confirm_reservation(p_case_id uuid,p_version bigint,p_summary_id uuid,p_has_id_card boolean,
  p_has_house_registration boolean,p_request_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_case private.sales_cases; v_summary private.sales_documents; v_doc private.sales_documents; v_result jsonb;
  v_payload jsonb := jsonb_build_object('case',p_case_id,'version',p_version,'summary',p_summary_id,
    'id_card',p_has_id_card,'house_registration',p_has_house_registration);
begin
  v_case := private.sales_lock_case(p_case_id,'financial.prepare');
  v_result := private.sales_replay('reservation.confirm',p_request_id,v_payload);
  if v_result is not null then return v_result; end if;
  if v_case.version is distinct from p_version then raise exception using errcode='PT409',message='stale_case'; end if;
  if v_case.brand<>'TARAVILLE' or v_case.status not in ('draft','reserved') or v_case.net_price_cents is null
    or (v_case.status='draft' and not exists(select 1 from public.leads where id=v_case.lead_id and closed_at is null))
    or (v_case.status='reserved' and exists(select 1 from private.sales_current_booking(p_case_id))) then
    raise exception using errcode='22023',message='reservation_unavailable';
  end if;
  select * into v_summary from private.sales_current_summary(p_case_id) where id=p_summary_id;
  if not found then raise exception using errcode='22023',message='current_summary_required'; end if;
  if coalesce((v_summary.payload->>'booking_cents')::bigint,0)<=0 then
    raise exception using errcode='22023',message='booking_amount_required';
  end if;
  if p_has_id_card is distinct from true or p_has_house_registration is distinct from true then
    raise exception using errcode='22023',message='customer_documents_required';
  end if;
  if v_case.status='draft' then
    perform 1 from private.sales_units u join private.sales_developments d on d.id=u.development_id
      where u.id=v_case.unit_id and u.is_active and d.is_active for share of u,d;
    if not found then raise exception using errcode='22023',message='active_unit_required'; end if;
    insert into private.sales_reservations(case_id,unit_id,confirmed_by) values(p_case_id,v_case.unit_id,auth.uid());
    update private.sales_cases set status='reserved' where id=p_case_id;
  elsif not exists(select 1 from private.sales_reservations where case_id=p_case_id and unit_id=v_case.unit_id and released_at is null) then
    raise exception using errcode='22023',message='active_reservation_required';
  end if;
  v_doc := private.sales_new_document(p_case_id,'booking','issued',v_summary.payload || jsonb_build_object(
    'summary_number',v_summary.number,'has_id_card',true,'has_house_registration',true),p_summary_id);
  update private.sales_documents set state='cancelled',cancelled_by=auth.uid(),cancelled_at=now(),
    cancel_reason='ถูกแทนที่โดย '||v_doc.number,version=version+1
    where case_id=p_case_id and kind='booking' and state='issued' and id<>v_doc.id;
  v_result := private.sales_touch_case(p_case_id,'reservation.confirm',jsonb_build_object('unit_id',v_case.unit_id,'document_id',v_doc.id))
    || jsonb_build_object('document_id',v_doc.id);
  return private.sales_remember('reservation.confirm',p_request_id,v_payload,v_result);
end $$;
create function public.sales_confirm_reservation(p_case_id uuid,p_version bigint,p_summary_id uuid,p_has_id_card boolean,
  p_has_house_registration boolean,p_request_id uuid) returns jsonb language sql security invoker set search_path='' as $$
  select private.sales_confirm_reservation(p_case_id,p_version,p_summary_id,p_has_id_card,p_has_house_registration,p_request_id)
$$;

-- Only the summary and reservation-contract checks change; the rest is the 20261103025305 definition.
create or replace function private.sales_sign_property_contract(p_case_id uuid,p_version bigint,p_summary_id uuid,p_down_count integer,
  p_evidence_path text,p_request_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  v_case private.sales_cases;
  v_summary private.sales_documents;
  v_doc private.sales_documents;
  v_template text;
  v_booked bigint;
  v_received numeric;
  v_down bigint;
  v_each bigint;
  v_rows jsonb;
  v_result jsonb;
  v_payload jsonb := jsonb_build_object('case',p_case_id,'version',p_version,'summary',p_summary_id,'count',p_down_count,'evidence',p_evidence_path);
begin
  v_case := private.sales_lock_case(p_case_id,'contract.sign');
  v_result := private.sales_replay('property.sign',p_request_id,v_payload);
  if v_result is not null then return v_result; end if;
  if v_case.version is distinct from p_version then raise exception using errcode='PT409',message='stale_case'; end if;
  if v_case.brand<>'TARAVILLE' or v_case.status<>'reserved' or p_down_count is null or p_down_count not between 0 and 98
    or not exists(select 1 from private.sales_reservations where case_id=p_case_id and unit_id=v_case.unit_id and released_at is null) then
    raise exception using errcode='22023',message='property_contract_unavailable';
  end if;
  select * into v_summary from private.sales_current_summary(p_case_id) where id=p_summary_id;
  if not found then raise exception using errcode='22023',message='current_summary_required'; end if;
  if not exists(select 1 from private.sales_current_booking(p_case_id)) then
    raise exception using errcode='22023',message='current_booking_contract_required';
  end if;
  select contract_text into v_template from private.sales_issuers where brand='TARAVILLE' for share;
  if length(btrim(coalesce(v_template,'')))=0 then raise exception using errcode='22023',message='approved_contract_text_required'; end if;
  perform private.sales_check_evidence(p_case_id,p_evidence_path,'agreement');
  v_booked := coalesce((v_summary.payload->>'booking_cents')::bigint,0);
  v_down := coalesce((v_summary.payload->>'down_cents')::bigint,0);
  if (v_down=0) is distinct from (p_down_count=0) or (p_down_count>0 and v_down<p_down_count) then
    raise exception using errcode='22023',message='invalid_downpayment_count';
  end if;
  if exists(select 1 from private.sales_refund_requests r join private.sales_payments p on p.id=r.root_payment_id
    where r.case_id=p_case_id and p.kind='booking' and r.state in ('pending','approved')) then
    raise exception using errcode='22023',message='resolve_pending_booking_refund';
  end if;
  select coalesce(sum((private.sales_payment_totals(coalesce(root_id,id))->>'free_cents')::numeric),0)
    into v_received from private.sales_payments where case_id=p_case_id and kind='booking' and voided_at is null;
  if v_received<0 or v_received>v_booked then raise exception using errcode='22023',message='booking_credit_exceeds_agreement'; end if;
  v_each := case when p_down_count>0 then v_down/p_down_count else 0 end;
  select jsonb_agg(jsonb_build_object('position',position,'label',label,'gross_cents',gross::text,'credit_cents',credit::text,
    'net_cents',(gross-credit)::text,'progress_percent',null,'needs_acceptance',false) order by position)
    into v_rows from (
      select 0 position,'เงินจอง' label,v_booked gross,v_received::bigint credit
      union all select 1,'วันทำสัญญา',coalesce((v_summary.payload->>'contract_cents')::bigint,0),0
      union all select n+1,'เงินดาวน์งวด '||n,v_each+case when n=p_down_count then v_down-v_each*p_down_count else 0 end,0
        from generate_series(1,p_down_count) n
      union all select p_down_count+2,'ยอดคงเหลือ',(v_summary.payload->>'balance_cents')::bigint,0
    ) schedule;
  v_doc := private.sales_new_document(p_case_id,'contract','signed',jsonb_build_object(
    'description','โครงการ '||(v_summary.payload->>'development')||' · แปลง '||(v_summary.payload->>'plot'),
    'contract_text',v_template,'total_cents',v_case.net_price_cents::text,'credit_cents',v_received::text,
    'schedule',v_rows,'unit_id',v_case.unit_id,'summary',v_summary.payload),p_summary_id,p_evidence_path);
  insert into private.sales_instalments(case_id,contract_id,position,label,gross_cents,credit_cents,needs_acceptance)
    select p_case_id,v_doc.id,(row->>'position')::integer,row->>'label',(row->>'gross_cents')::bigint,(row->>'credit_cents')::bigint,false
    from jsonb_array_elements(v_rows) row;
  perform private.sales_apply_credits(p_case_id,v_doc.id);
  update private.sales_cases set status='contracted' where id=p_case_id;
  update private.sales_payment_requests set state='rejected',version=version+1 where case_id=p_case_id and kind='booking' and state='pending';
  v_result := private.sales_touch_case(p_case_id,'property.sign',jsonb_build_object('document_id',v_doc.id))
    || jsonb_build_object('document_id',v_doc.id);
  return private.sales_remember('property.sign',p_request_id,v_payload,v_result);
end $$;

-- Adds the current summary, the reservation contract and whether another case holds the plot; the old keys are unchanged.
create or replace function private.sales_reservation_detail(p_case_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_case private.sales_cases; v_options jsonb := '[]';
begin
  perform private.sales_require('financial.view',p_case_id);
  select * into v_case from private.sales_cases where id=p_case_id and brand='TARAVILLE';
  if not found then return null; end if;
  if (v_case.status='reserved' and private.sales_allowed('financial.prepare',p_case_id))
    or (v_case.status='contracted' and private.sales_allowed('contract.amend',p_case_id)) then
    select coalesce(jsonb_agg(jsonb_build_object('id',u.id,'label',d.name || ' · ' || u.code) order by d.name,u.code,u.id),'[]')
      into v_options from private.sales_units u join private.sales_developments d on d.id=u.development_id
      where u.is_active and d.is_active and not exists(select 1 from private.sales_reservations r where r.unit_id=u.id and r.released_at is null);
  end if;
  return jsonb_build_object('active',exists(select 1 from private.sales_reservations where case_id=p_case_id and released_at is null),
    'options',v_options,
    'summary',(select jsonb_build_object('id',s.id,'number',s.number,'development',s.payload->>'development','plot',s.payload->>'plot',
      'total_cents',s.payload->>'total_cents','booking_cents',s.payload->>'booking_cents') from private.sales_current_summary(p_case_id) s),
    'booking_contract_id',(select b.id from private.sales_current_booking(p_case_id) b),
    'is_taken',exists(select 1 from private.sales_reservations where unit_id=v_case.unit_id and case_id<>p_case_id and released_at is null));
end $$;

-- hasSummary and isBookingDue now mean the current summary; adds hasBookingContract and isPlotTaken.
create or replace function private.sales_case_facts(p_case_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_today date := (now() at time zone 'Asia/Bangkok')::date;
  v_result jsonb;
begin
  with cases as materialized (
    select c.id,c.brand,c.status,c.net_price_cents,c.handover_date,p.total_cents design_total,p.instalments design_instalments,
      private.sales_can_collect_design(c) design_collectable,private.sales_agreement_detail(c.id) agreement
    from private.sales_cases c
    left join private.sales_design_plans p on p.case_id=c.id
    where c.id=p_case_id
  ), facts as (
    select c.*,
      contract.d contract,quote.offered,quote.accepted,quote.offered_id,booking.d summary,
      pending.n pending,pending.since pending_since,refunds.n refunds,refunds.since refund_since,
      work.next work_next,work.acceptance,work.overdue,work.overdue_since,
      design.overdue design_overdue,design.overdue_since design_overdue_since,designfacts.design_facts,
      coalesce(c.design_total > design.received
        and not coalesce(contract.d->>'state'='signed' and contract.d->'payload'->'design_fee_separate' is distinct from 'true'::jsonb,false)
        and c.status<>'cancelled',false) design_outstanding
    from cases c
    left join lateral (
      select d from jsonb_array_elements(c.agreement->'documents') d
      where d->>'kind'='contract' and d->>'state' in ('draft','awaiting_signature','signed')
      order by (d->>'revision')::integer desc,d->>'id' limit 1
    ) contract on true
    cross join lateral (
      select count(*) filter (where item->>'state'='offered') offered,
        count(*) filter (where item->>'state'='accepted') accepted,
        (array_agg(item->>'id' order by (item->>'revision')::integer desc, item->>'id')
          filter (where item->>'state'='offered'))[1] offered_id
      from jsonb_array_elements(c.agreement->'documents') doc(item) where item->>'kind'='quotation'
        and item->'payload'->'price_set' is distinct from 'false'::jsonb
        and (item->'payload'->>'total_cents')::numeric > 0
    ) quote
    left join lateral (
      select d.payload d from private.sales_current_summary(c.id) d
    ) booking on true
    cross join lateral (
      select count(*) n,min(r.created_at) since from private.sales_payment_requests r where r.case_id=c.id and r.state='pending'
    ) pending
    cross join lateral (
      select count(*) n,min(case when r.state='pending' then r.requested_at else r.decided_at end) since
      from private.sales_refund_requests r where r.case_id=c.id
        and (r.state='approved' or (r.state='pending' and r.requested_by<>auth.uid()))
    ) refunds
    cross join lateral (
      select
        (jsonb_agg(jsonb_build_object('id',i.r->'id','label',i.r->'label','needsAcceptance',i.r->'needs_acceptance',
          'accepted',i.r->>'accepted_at' is not null,'hasInvoice',i.r->>'invoice_id' is not null,
          'outstanding',i.cents>0,'isCreditCovered',i.r->>'net_cents'='0')
          order by (i.r->>'position')::integer,i.r->>'id') filter (where i.cents>0
            or i.r->>'invoice_id' is null or ((i.r->>'needs_acceptance')::boolean and i.r->>'accepted_at' is null)))->0 as next,
        count(*) filter (where c.status='contracted' and (i.r->>'needs_acceptance')::boolean and i.r->>'accepted_at' is null) acceptance,
        count(*) filter (where i.overdue) overdue, min(i.due) filter (where i.overdue) overdue_since
      from (
        select r,due.due,outstanding.cents,
          c.status<>'cancelled' and coalesce((r->'balance'->>'is_active')::boolean,false)
            and outstanding.cents>0 and due.due<v_today overdue
        from jsonb_array_elements(c.agreement->'instalments') r
        left join private.sales_invoices invoice on invoice.id=(r->>'invoice_id')::uuid
        cross join lateral (select coalesce(invoice.due_date,(r->>'due_date')::date) due) due
        cross join lateral (select coalesce((r->'balance'->>'outstanding_cents')::numeric,(r->>'net_cents')::numeric) cents) outstanding
        where (r->>'is_active')::boolean
      ) i
    ) work
    cross join lateral (
      select
        (select coalesce(sum(p.amount_cents-(private.sales_payment_totals(coalesce(p.root_id,p.id))->>'refunded_cents')::numeric),0)
          from private.sales_payments p where p.case_id=c.id and p.kind='design_fee' and p.voided_at is null) received,
        count(*) overdue,min(i.due_date) overdue_since
      from private.sales_design_invoices i
      where i.case_id=c.id and i.cancelled_at is null and i.due_date<v_today and c.status<>'cancelled'
        and not coalesce(contract.d->>'state'='signed' and contract.d->'payload'->'design_fee_separate' is distinct from 'true'::jsonb,false)
        and i.amount_cents > coalesce((select sum(p.amount_cents-(private.sales_payment_totals(coalesce(p.root_id,p.id))->>'refunded_cents')::numeric)
          from private.sales_payment_requests r join private.sales_payments p on p.request_id=r.id
          where r.design_invoice_id=i.id and p.voided_at is null),0)
    ) design
    cross join lateral (
      -- Mirrors designFacts()/canCollectDesign() in src/lib/sales/tasks.ts (ADR 0058).
      select jsonb_build_object(
        'canCollect',c.design_collectable
          and not exists(select 1 from private.sales_payments p join private.sales_payment_requests r on r.id=p.request_id
            where p.case_id=c.id and p.kind='design_fee' and r.design_invoice_id is null)
          and not exists(select 1 from private.sales_payment_requests r where r.case_id=c.id and r.kind='design_fee'
            and r.state='pending' and r.design_invoice_id is null),
        'feesPaid',c.design_total is not null and design.received>=c.design_total,
        'hasQuotation',exists(select 1 from jsonb_array_elements(c.agreement->'documents') q where q->>'kind'='quotation' and q->>'state'<>'cancelled'),
        'instalments',coalesce((select jsonb_agg(jsonb_build_object('amount',amount.v,
            'bill',case when bill.id is null then 'none' when bill.open then 'open' else 'settled' end,'billId',bill.id) order by amount.n)
          from jsonb_array_elements_text(c.design_instalments) with ordinality amount(v,n)
          left join lateral (
            select b.id,not exists(select 1 from private.sales_payment_requests r where r.design_invoice_id=b.id and r.state in ('pending','confirmed'))
              and not exists(select 1 from private.sales_payment_requests r join private.sales_payments p on p.request_id=r.id
                where r.design_invoice_id=b.id and p.voided_at is null and p.amount_cents-(private.sales_payment_totals(coalesce(p.root_id,p.id))->>'refunded_cents')::numeric<>0) open
            from private.sales_design_invoices b where b.case_id=c.id and b.position=amount.n and b.cancelled_at is null
            order by b.created_at desc,b.id desc limit 1
          ) bill on true),'[]'::jsonb)) design_facts
    ) designfacts
  )
  select jsonb_build_object(
    'waiting_since',least(f.pending_since,f.refund_since,
      f.overdue_since::timestamp at time zone 'Asia/Bangkok',f.design_overdue_since::timestamp at time zone 'Asia/Bangkok'),
    'pending',f.pending,'acceptance',f.acceptance,'refunds',f.refunds,'overdue',f.overdue+f.design_overdue,
    'designOutstanding',f.design_outstanding,
    'input',jsonb_build_object('hasNetPrice',f.net_price_cents is not null,'hasSummary',f.summary is not null,
      'hasBookingContract',exists(select 1 from private.sales_current_booking(f.id)),
      'hasBookingReceipt',exists(select 1 from private.sales_payments p where p.case_id=f.id and p.kind='booking' and p.voided_at is null),
      'isPlotTaken',exists(select 1 from private.sales_cases c join private.sales_reservations r on r.unit_id=c.unit_id
        where c.id=f.id and c.brand='TARAVILLE' and r.case_id<>c.id and r.released_at is null),
      'isBookingDue',coalesce((f.summary->>'booking_cents')::numeric>0,false),'hasDesignPlan',f.design_total is not null,
      'pendingPayments',f.pending,'refundsToAct',f.refunds,
      'plotHeld',exists(select 1 from private.sales_reservations r where r.case_id=f.id and r.released_at is null),
      'isSettled',(f.agreement->>'is_settled')::boolean,
      'hasHandover',f.handover_date is not null,
      'canComplete',exists(select 1 from public.staff where id=auth.uid() and is_active and role='executive'),
      'quotations',jsonb_build_object('offered',f.offered,'accepted',f.accepted,'offeredId',f.offered_id),
      'contract',case f.contract->>'state' when 'awaiting_signature' then 'awaiting' else coalesce(f.contract->>'state','none') end,
      'contractId',f.contract->>'id','instalment',f.work_next,
      'design',case when f.brand='BAAN_KUNAPAP' then f.design_facts end))
  into v_result
  from facts f;
  return v_result;
end $$;

revoke all on function private.sales_current_summary(uuid),private.sales_current_booking(uuid),
  private.sales_confirm_reservation(uuid,bigint,uuid,boolean,boolean,uuid),
  public.sales_confirm_reservation(uuid,bigint,uuid,boolean,boolean,uuid) from public,anon,authenticated;
grant execute on function private.sales_confirm_reservation(uuid,bigint,uuid,boolean,boolean,uuid),
  public.sales_confirm_reservation(uuid,bigint,uuid,boolean,boolean,uuid) to authenticated;

commit;
