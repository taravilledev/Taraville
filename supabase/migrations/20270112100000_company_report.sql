-- The company report (ADR 0098): one definition of an unpaid bill, the list of bills and receipts, and the numbers of one period.
begin;

-- Every bill that still waits for money, one row per paper: a transfer-day paper covers several instalments.
-- billed_cents is what the paper asks for, moved by any contract change after it. waiting_cents is money staff recorded that nobody has confirmed. A down payment names no bill, so it shows on the first open one.
create function private.sales_open_bills(p_due_until date default null)
returns table(bill_id uuid,case_id uuid,document_id uuid,label text,due_date date,billed_cents numeric,outstanding_cents numeric,waiting_cents numeric,group_key text)
language sql stable security definer set search_path = '' as $$
  with contract as (
    select min(i.id::text) filter (where b.owed>0) bill_id,c.id case_id,d.id document_id,
      case when count(*) filter (where b.owed>0)>1 then 'ยอดชำระวันโอน' else min(s.label) filter (where b.owed>0) end label,min(i.due_date) due_date,
      (d.payload->>'net_cents')::numeric+(select coalesce(sum(m.amount_cents),0) from private.sales_invoices j join private.sales_invoice_adjustments m on m.invoice_id=j.id
        where j.document_id=d.id and m.created_at>d.created_at) billed,sum(b.owed) outstanding,array_agg(i.id) invoice_ids,d.payload->>'point' is not distinct from 'transfer' is_transfer
    from private.sales_cases c join private.sales_invoices i on i.case_id=c.id
    join private.sales_instalments s on s.id=i.instalment_id and s.is_active
    join private.sales_documents d on d.id=i.document_id
    cross join lateral (select t.balance,(t.balance->>'outstanding_cents')::numeric owed from (select private.sales_invoice_totals(i.id) balance) t) b
    where c.status<>'cancelled' and i.cancelled_at is null and (p_due_until is null or i.due_date<=p_due_until) and (b.balance->>'is_active')::boolean
    group by c.id,d.id
    having sum(b.owed)>0
  ), ranked as (
    select x.*,not x.is_transfer and row_number() over (partition by x.case_id,x.is_transfer order by x.due_date,x.bill_id)=1 takes_down
    from contract x
  )
  select x.bill_id::uuid,x.case_id,x.document_id,x.label,x.due_date,x.billed,x.outstanding,
    (select coalesce(sum(r.amount_cents),0) from private.sales_payment_requests r where r.case_id=x.case_id and r.state='pending'
      and (r.invoice_id=any(x.invoice_ids) or (r.is_transfer and x.is_transfer) or (r.is_down and x.takes_down))),'contract'
  from ranked x
  union all
  select i.id,c.id,i.document_id,i.label,i.due_date,i.amount_cents,i.amount_cents-p.received,
    (select coalesce(sum(r.amount_cents),0) from private.sales_payment_requests r where r.design_invoice_id=i.id and r.state='pending'),'design'
  from private.sales_cases c join private.sales_design_invoices i on i.case_id=c.id
  join private.sales_documents d on d.id=i.document_id and d.state='issued'
  cross join lateral (
    select coalesce(sum(p.amount_cents-(private.sales_payment_totals(coalesce(p.root_id,p.id))->>'refunded_cents')::numeric),0) received
    from private.sales_payment_requests r join private.sales_payments p on p.request_id=r.id
    where r.design_invoice_id=i.id and p.voided_at is null
  ) p
  where i.cancelled_at is null and (p_due_until is null or i.due_date<=p_due_until) and private.sales_can_collect_design(c)
    and i.amount_cents>p.received
  union all
  select b.document_id,c.id,b.document_id,'เงินจอง',b.due_date,(d.payload->>'net_cents')::numeric,b.outstanding_cents,
    (select coalesce(sum(r.amount_cents),0) from private.sales_payment_requests r where r.case_id=c.id and r.kind='booking' and r.state='pending'),'contract'
  from private.sales_cases c cross join lateral private.sales_booking_invoice(c.id) b
  join private.sales_documents d on d.id=b.document_id
  where c.status='reserved' and (p_due_until is null or b.due_date<=p_due_until) and b.outstanding_cents>0
$$;

-- The overview reads the same definition, so its list and the report can never disagree.
create or replace function private.sales_dashboard_overview(p_brand text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_today date := (now() at time zone 'Asia/Bangkok')::date;
  v_result jsonb;
begin
  if (private.sales_actor()).role <> 'executive' then
    raise exception using errcode='42501', message='executive_required';
  end if;
  if p_brand is not null and p_brand not in ('BAAN_KUNAPAP','TARAVILLE') then
    raise exception using errcode='22023', message='invalid_brand';
  end if;

  with cases as materialized (
    select c.id,c.code,c.status,c.brand,coalesce(c.customer_snapshot->>'full_name','') customer
    from private.sales_cases c where p_brand is null or c.brand=p_brand
  ), leads as materialized (
    select l.id,concat_ws(' ',nullif(l.name_title,''),l.first_name,nullif(l.last_name,'')) customer,
      l.brand,l.created_at,s.full_name owner
    from public.leads l join public.staff s on s.id=l.owner_id
    where p_brand is null or l.brand=p_brand
  ), signed as (
    select distinct on (c.id) (d.payload->>'total_cents')::numeric amount
    from cases c join private.sales_documents d on d.case_id=c.id
    where c.status='contracted' and d.kind='contract' and d.state='signed'
    order by c.id,d.revision desc,d.id
  ), cash as (
    select p.amount_cents from private.sales_payments p join cases c on c.id=p.case_id where p.voided_at is null
    union all
    select -p.amount_cents from private.sales_payouts p join cases c on c.id=p.case_id
  ), stage_dates as (
    select c.id,
      min(d.created_at) filter (where d.kind='quotation' and d.state='offered'
        and d.payload->'price_set' is distinct from 'false'::jsonb
        and (d.payload->>'total_cents')::numeric>0) quotation,
      min(d.finalized_at) filter (where d.kind='contract' and d.state='awaiting_signature') signature
    from cases c join private.sales_documents d on d.case_id=c.id
    where c.status in ('draft','reserved')
      and ((d.kind='quotation' and d.state='offered') or (d.kind='contract' and d.state='awaiting_signature'))
    group by c.id
  ), due as materialized (
    select b.bill_id id,c.id case_id,c.code,c.customer,c.brand,b.label,b.due_date,b.outstanding_cents outstanding,b.group_key,b.document_id
    from private.sales_open_bills(v_today+7) b join cases c on c.id=b.case_id
  )
  select jsonb_build_object(
    'leadsTotal',(select count(*) from leads),
    'signedTotal',(select coalesce(sum(amount),0)::text from signed),
    'signedCount',(select count(*) from signed),
    -- ADR 0087: money allocated to transfer fee and meter rows is not house money.
    'received',((select coalesce(sum(amount_cents),0) from cash)-(select coalesce(sum(a.amount_cents),0) from private.sales_allocations a
      join cases c on c.id=a.case_id join private.sales_invoices i on i.id=a.invoice_id
      join private.sales_instalments s on s.id=i.instalment_id where s.charge_kind='transfer'))::text,
    'pending',(select count(*) from private.sales_payment_requests r join cases c on c.id=r.case_id where r.state='pending'),
    'leads',coalesce((select jsonb_agg(to_jsonb(l) order by l.created_at desc,l.id desc)
      from (select * from leads order by created_at desc,id desc limit 5) l),'[]'::jsonb),
    'due',coalesce((select jsonb_agg(jsonb_build_object(
      'id',d.id,'case_id',d.case_id,'code',d.code,'customer',d.customer,'brand',d.brand,
      'label',d.label,'due_date',d.due_date,'outstanding',d.outstanding::text,'group',d.group_key,'document_id',d.document_id)
      order by d.due_date,d.code,d.id)
      from (select * from due order by due_date,code,id limit 6) d),'[]'::jsonb),
    'dueCount',(select count(*) from due),
    -- Work schedules do not record when an instalment actually started waiting for inspection.
    'stageSince',coalesce((select jsonb_object_agg(s.id,jsonb_build_object(
      'quotation',s.quotation,'signature',s.signature,'acceptance',null)) from stage_dates s),'{}'::jsonb)
  ) into v_result;
  return v_result;
end $$;

-- Bills still waiting for money today, and the receipts of a period with the bills each one paid.
create function private.sales_bill_report(p_from date,p_to date,p_brand text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_result jsonb;
begin
  if (private.sales_actor()).role <> 'executive' then raise exception using errcode='42501',message='executive_required'; end if;
  if p_brand not in ('BAAN_KUNAPAP','TARAVILLE') then raise exception using errcode='22023',message='invalid_brand'; end if;
  if p_from is null or p_to is null or p_from>p_to then raise exception using errcode='22023',message='invalid_date_range'; end if;
  select jsonb_build_object(
    'bills',coalesce((select jsonb_agg(jsonb_build_object('document_id',b.document_id,'number',d.number,'case_id',c.id,'code',c.code,'brand',c.brand,
        'customer',coalesce(c.customer_snapshot->>'full_name',''),'label',b.label,'issued_on',d.document_date,'due_date',b.due_date,
        'billed_cents',b.billed_cents::text,'outstanding_cents',b.outstanding_cents::text,'waiting_cents',b.waiting_cents::text) order by b.due_date,d.number)
      from private.sales_open_bills() b join private.sales_cases c on c.id=b.case_id join private.sales_documents d on d.id=b.document_id
      where p_brand is null or c.brand=p_brand),'[]'::jsonb),
    'receipts',coalesce((select jsonb_agg(jsonb_build_object('document_id',d.id,'number',d.number,'case_id',c.id,'code',c.code,'brand',c.brand,
        'customer',coalesce(c.customer_snapshot->>'full_name',''),'label',coalesce(d.payload->>'description',''),'paid_date',p.paid_date,'method',p.method,
        'amount_cents',p.amount_cents::text,'bills',to_jsonb(paid.numbers)) order by p.paid_date desc,d.number desc)
      from private.sales_receipts r join private.sales_payments p on p.id=r.payment_id and p.voided_at is null
      join private.sales_documents d on d.id=r.document_id join private.sales_cases c on c.id=r.case_id
      join private.sales_payments root on root.id=r.root_payment_id
      left join private.sales_payment_requests q on q.id=coalesce(p.request_id,root.request_id)
      cross join lateral (
        select coalesce(array_agg(n.number order by n.number),'{}') numbers from (
          select b.number from private.sales_allocations a join private.sales_invoices i on i.id=a.invoice_id
            join private.sales_documents b on b.id=i.document_id
            where a.root_payment_id=r.root_payment_id and p.kind<>'booking' and a.source_kind<>'refund' group by b.id having sum(a.amount_cents)>0
          union
          select b.number from private.sales_design_invoices i join private.sales_documents b on b.id=i.document_id where i.id=q.design_invoice_id
          union
          select b.number from private.sales_documents b where p.kind='booking' and b.case_id=c.id and b.kind='invoice'
            and b.payload->>'point'='booking' and b.created_at<=root.confirmed_at) n) paid
      where r.is_active and p.paid_date between p_from and p_to and (p_brand is null or c.brand=p_brand)),'[]'::jsonb)
  ) into v_result;
  return v_result;
end $$;

-- The numbers of one period. Not callable from outside: company_report checks who asks.
create function private.company_report_period(p_from date,p_to date) returns jsonb
language sql stable security definer set search_path = '' as $$
  with receipts as (
    select c.brand,c.responsible_id,p.amount_cents from private.sales_receipts r join private.sales_payments p on p.id=r.payment_id
    join private.sales_cases c on c.id=r.case_id where r.is_active and p.voided_at is null and p.paid_date between p_from and p_to
  ), signed as (
    select c.brand,c.responsible_id,(d.payload->>'total_cents')::numeric amount from private.sales_documents d join private.sales_cases c on c.id=d.case_id
    where d.kind='contract' and d.state='signed' and (d.finalized_at at time zone 'Asia/Bangkok')::date between p_from and p_to
  ), leads as (
    select l.brand,l.owner_id from public.leads l where l.privacy_mode='real' and (l.created_at at time zone 'Asia/Bangkok')::date between p_from and p_to
  ), opened as (
    select c.brand,c.responsible_id from private.sales_cases c where (c.created_at at time zone 'Asia/Bangkok')::date between p_from and p_to
  ), ended as (
    select distinct c.id,c.brand,e.action from private.sales_events e join private.sales_cases c on c.id=e.case_id
      and c.status=case e.action when 'case.complete' then 'completed' else 'cancelled' end
    where e.action in ('case.complete','case.closeout') and (e.created_at at time zone 'Asia/Bangkok')::date between p_from and p_to
  ), sales as (
    select 'web' metric,brand,count(*)::numeric n from private.web_enquiries where (submitted_at at time zone 'Asia/Bangkok')::date between p_from and p_to group by brand
    union all select 'leads',brand,count(*) from leads group by brand
    union all select 'opened',brand,count(*) from opened group by brand
    union all select 'signed',brand,count(*) from signed group by brand
    union all select 'signed_cents',brand,sum(amount) from signed group by brand
    union all select 'handover',brand,count(*) from private.sales_cases where status<>'cancelled' and handover_date between p_from and p_to group by brand
    union all select case action when 'case.complete' then 'closed' else 'cancelled' end,brand,count(*) from ended group by action,brand
    union all select 'receipts',brand,count(*) from receipts group by brand
    union all select 'received_cents',brand,sum(amount_cents) from receipts group by brand
  ), people as (
    select x.id,sum(x.leads) leads,sum(x.opened) opened,sum(x.signed) signed,sum(x.signed_cents) signed_cents,sum(x.received_cents) received_cents from (
      select owner_id id,1 leads,0 opened,0 signed,0::numeric signed_cents,0::numeric received_cents from leads
      union all select responsible_id,0,1,0,0,0 from opened
      union all select responsible_id,0,0,1,amount,0 from signed
      union all select responsible_id,0,0,0,0,amount_cents from receipts) x group by x.id
  ), costs as (
    select project_id,cost_group,sum(amount_cents) amount from private.stock_cost_live where cost_date between p_from and p_to group by 1,2
  )
  select jsonb_build_object(
    'refunded_cents',(select coalesce(sum(amount_cents),0)::text from private.sales_payouts where paid_date between p_from and p_to),
    'billed',(select jsonb_build_object('count',count(*),'cents',coalesce(sum((payload->>'net_cents')::numeric),0)::text) from private.sales_documents
      where kind='invoice' and state='issued' and document_date between p_from and p_to),
    'sales',coalesce((select jsonb_object_agg(m.metric,m.brands) from (select metric,jsonb_object_agg(brand,n::text) brands from sales group by metric) m),'{}'::jsonb),
    'people',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'name',s.full_name,'leads',p.leads,'opened',p.opened,'signed',p.signed,
      'signed_cents',p.signed_cents::text,'received_cents',p.received_cents::text) order by p.received_cents desc,s.full_name,s.id)
      from people p join public.staff s on s.id=p.id),'[]'::jsonb),
    'costs',coalesce((select jsonb_object_agg(g.cost_group,g.amount::text) from (select cost_group,sum(amount) amount from costs group by 1) g),'{}'::jsonb),
    'sites',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'code',p.code,'site_name',p.site_name,'cost_kind',p.cost_kind,'cents',t.amount::text) order by t.amount desc,p.code)
      from (select project_id,sum(amount) amount from costs group by 1) t join public.projects p on p.id=t.project_id),'[]'::jsonb))
$$;

create function private.company_report(p_from date,p_to date,p_prev_from date,p_prev_to date) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_today date := (now() at time zone 'Asia/Bangkok')::date; v_year date; v_result jsonb;
begin
  if (private.sales_actor()).role <> 'executive' then raise exception using errcode='42501',message='executive_required'; end if;
  if p_from is null or p_to is null or p_prev_from is null or p_prev_to is null or p_from>p_to or p_prev_from>p_prev_to then
    raise exception using errcode='22023',message='invalid_date_range';
  end if;
  v_year := date_trunc('year',p_to)::date;
  select jsonb_build_object('now',private.company_report_period(p_from,p_to),'prev',private.company_report_period(p_prev_from,p_prev_to),
    'open',(select jsonb_object_agg(g.name,jsonb_build_object('count',coalesce(t.n,0),'cents',coalesce(t.amount,0)::text)) from unnest(array['late','soon','later']) g(name)
      left join (select case when due_date<v_today then 'late' when due_date<=v_today+7 then 'soon' else 'later' end name,count(*) n,sum(outstanding_cents) amount
        from private.sales_open_bills() group by 1) t on t.name=g.name),
    'to_pay',(select jsonb_build_object('count',count(*),'cents',coalesce(sum(amount_cents),0)::text) from private.stock_cost_live where not is_paid),
    'months',(select jsonb_agg(jsonb_build_object('month',to_char(m.day,'YYYY-MM'),'received_cents',coalesce(r.amount,0)::text,'spent_cents',coalesce(c.amount,0)::text) order by m.day)
      from (select (v_year+make_interval(months=>n))::date as day from generate_series(0,11) n) m
      left join (select date_trunc('month',p.paid_date)::date as day,sum(p.amount_cents) amount from private.sales_receipts r join private.sales_payments p on p.id=r.payment_id
        where r.is_active and p.voided_at is null and p.paid_date>=v_year and p.paid_date<v_year+interval '1 year' group by 1) r on r.day=m.day
      left join (select date_trunc('month',cost_date)::date as day,sum(amount_cents) amount from private.stock_cost_live
        where cost_date>=v_year and cost_date<v_year+interval '1 year' group by 1) c on c.day=m.day)
  ) into v_result;
  return v_result;
end $$;

create function public.sales_bill_report(p_from date,p_to date,p_brand text) returns jsonb
language sql security invoker set search_path = '' as $$ select private.sales_bill_report(p_from,p_to,p_brand) $$;
create function public.company_report(p_from date,p_to date,p_prev_from date,p_prev_to date) returns jsonb
language sql security invoker set search_path = '' as $$ select private.company_report(p_from,p_to,p_prev_from,p_prev_to) $$;

revoke all on function private.sales_open_bills(date),private.company_report_period(date,date),
  private.sales_bill_report(date,date,text),public.sales_bill_report(date,date,text),
  private.company_report(date,date,date,date),public.company_report(date,date,date,date) from public,anon,authenticated;
grant execute on function private.sales_bill_report(date,date,text),public.sales_bill_report(date,date,text),
  private.company_report(date,date,date,date),public.company_report(date,date,date,date) to authenticated;
notify pgrst, 'reload schema';
commit;
