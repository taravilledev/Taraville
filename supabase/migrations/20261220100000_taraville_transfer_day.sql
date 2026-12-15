begin;

-- ADR 0087 phase 3. Decisions 3-5: an unfinished house cannot be transferred; down payments can be added after signing;
-- the transfer-day amount adds the transfer fee and meters as their own charges and moves the house price by the freebies difference.

-- Decision 3: a house that is not finished cannot be transferred or handed over. The free-text build note stays.
alter table private.sales_units add column is_finished boolean not null default false;

-- p_is_finished is new and optional: left out, the plot keeps its value.
drop function public.sales_save_unit(uuid,bigint,uuid,text,jsonb,text,boolean,uuid,uuid);
drop function private.sales_save_unit(uuid,bigint,uuid,text,jsonb,text,boolean,uuid,uuid);
create function private.sales_save_unit(p_id uuid,p_expected_version bigint,p_development_id uuid,p_code text,p_details jsonb,
  p_list_price_cents text,p_is_active boolean,p_house_model_id uuid,p_request_id uuid,
  p_is_finished boolean default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_row private.sales_units; v_result jsonb; v_model private.sales_house_models; v_details jsonb := p_details;
  v_payload jsonb := jsonb_build_object('id',p_id,'version',p_expected_version,'development',p_development_id,
    'code',p_code,'details',p_details,'price',p_list_price_cents,'active',p_is_active,'model',p_house_model_id,'finished',p_is_finished);
begin
  perform private.sales_require('catalog.manage');
  v_result := private.sales_replay('unit.save',p_request_id,v_payload);
  if v_result is not null then return v_result; end if;
  if p_id is not null then
    select * into v_row from private.sales_units where id = p_id for update;
    if not found then raise exception using errcode='22023',message='unit_unavailable'; end if;
  end if;
  if p_house_model_id is not null then
    select * into v_model from private.sales_house_models where id = p_house_model_id;
    if not found or v_model.brand <> 'TARAVILLE' or (not v_model.is_active and p_house_model_id is distinct from v_row.house_model_id) then
      raise exception using errcode='22023',message='unit_house_model_invalid';
    end if;
    v_details := coalesce(p_details,'{}'::jsonb) || jsonb_build_object('model',v_model.code);
  end if;
  if p_id is null then
    if p_expected_version is not null then raise exception using errcode='22023',message='invalid_version'; end if;
    if not exists(select 1 from private.sales_developments where id = p_development_id and is_active) then
      raise exception using errcode='22023',message='development_unavailable';
    end if;
    insert into private.sales_units(development_id,code,details,list_price_cents,is_active,house_model_id,is_finished,created_by)
      values(p_development_id,btrim(p_code),v_details,private.sales_money(p_list_price_cents),p_is_active,p_house_model_id,coalesce(p_is_finished,false),auth.uid()) returning * into v_row;
  else
    if p_expected_version is distinct from v_row.version then raise exception using errcode='PT409',message='stale_unit'; end if;
    if v_row.development_id is distinct from p_development_id then raise exception using errcode='22023',message='unit_development_immutable'; end if;
    update private.sales_units set code = btrim(p_code),details = v_details,list_price_cents = private.sales_money(p_list_price_cents),
      is_active = p_is_active,house_model_id = p_house_model_id,
      is_finished = coalesce(p_is_finished,is_finished),version = version + 1 where id = p_id returning * into v_row;
  end if;
  insert into private.sales_events(actor_id,action,detail) values(auth.uid(),'unit.save',jsonb_build_object('id',v_row.id));
  return private.sales_remember('unit.save',p_request_id,v_payload,jsonb_build_object('id',v_row.id,'version',v_row.version));
end $$;
create function public.sales_save_unit(p_id uuid,p_expected_version bigint,p_development_id uuid,p_code text,p_details jsonb,
  p_list_price_cents text,p_is_active boolean,p_house_model_id uuid,p_request_id uuid,p_is_finished boolean default null)
returns jsonb language sql security invoker set search_path='' as $$
  select private.sales_save_unit(p_id,p_expected_version,p_development_id,p_code,p_details,p_list_price_cents,p_is_active,
    p_house_model_id,p_request_id,p_is_finished)
$$;
revoke all on function private.sales_save_unit(uuid,bigint,uuid,text,jsonb,text,boolean,uuid,uuid,boolean),
  public.sales_save_unit(uuid,bigint,uuid,text,jsonb,text,boolean,uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function private.sales_save_unit(uuid,bigint,uuid,text,jsonb,text,boolean,uuid,uuid,boolean),
  public.sales_save_unit(uuid,bigint,uuid,text,jsonb,text,boolean,uuid,uuid,boolean) to authenticated;

-- Adds is_finished to each plot.
create or replace function private.sales_bootstrap() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_actor public.staff := private.sales_actor(); v_cases jsonb; v_leads jsonb; v_customers jsonb;
  v_staff jsonb := '[]'; v_catalog jsonb := '[]'; v_models jsonb := '[]'; v_can_create boolean;
begin
  select coalesce(jsonb_agg(x.value order by x.created_at desc),'[]') into v_cases from (
    select jsonb_build_object('id',c.id,'code',c.code,'brand',c.brand,'status',c.status,'version',c.version,
      'customer_name',c.customer_snapshot->>'full_name','lead_id',c.lead_id,
      'responsible_id',c.responsible_id,'can_finance',private.sales_allowed('financial.view',c.id)) as value,c.created_at
    from private.sales_cases c where private.sales_allowed('case.view',c.id) or private.sales_allowed('financial.view',c.id)
    order by c.created_at desc,c.id limit 100
  ) x;
  select coalesce(jsonb_agg(jsonb_build_object('id',l.id,'brand',l.brand,'full_name',concat_ws(' ',l.first_name,l.last_name),
    'owner_id',l.owner_id,'project_id',p.id,'project_code',p.code) order by l.created_at desc),'[]') into v_leads
    from public.leads l left join public.projects p on p.lead_id = l.id and p.status = 'active'
    where l.closed_at is null and private.sales_allowed('case.create',null,l.id);
  v_can_create := jsonb_array_length(v_leads) > 0;
  select coalesce(jsonb_agg(jsonb_build_object('id',cu.id,'brand',cu.brand,'full_name',cu.full_name,'phone',cu.phone) order by cu.full_name),'[]')
    into v_customers from private.sales_customers cu where v_actor.role = 'executive' or cu.created_by = v_actor.id or exists (
      select 1 from private.sales_cases c where c.customer_id = cu.id
      and (private.sales_allowed('case.view',c.id) or private.sales_allowed('financial.view',c.id))
    );
  if v_can_create or private.sales_allowed('catalog.manage') or private.sales_allowed('website.manage') then
    select coalesce(jsonb_agg(jsonb_build_object('id',d.id,'name',d.name,'address',d.address,'is_active',d.is_active,'version',d.version,
      'units',coalesce((select jsonb_agg(jsonb_build_object('id',u.id,'code',u.code,'details',u.details,'house_model_id',u.house_model_id,
        'list_price_cents',u.list_price_cents::text,'is_active',u.is_active,'is_finished',u.is_finished,'version',u.version,
        'is_available',not exists(select 1 from private.sales_reservations r where r.unit_id = u.id and r.released_at is null)) order by u.code)
        from private.sales_units u where u.development_id = d.id),'[]')) order by d.name),'[]') into v_catalog from private.sales_developments d;
    select coalesce(jsonb_agg(jsonb_build_object('id',m.id,'brand',m.brand,'code',m.code,'name',m.name,'series',m.series,'storeys',m.storeys,
      'bedrooms',m.bedrooms,'bathrooms',m.bathrooms,'parking',m.parking,'usable_area_m2',m.usable_area_m2::text,'min_land_wah2',m.min_land_wah2::text,
      'frontage_m',m.frontage_m::text,'depth_m',m.depth_m::text,'is_active',m.is_active,'is_published',m.published_at is not null,'version',m.version)
      order by m.brand,m.code),'[]') into v_models from private.sales_house_models m;
  end if;
  if v_actor.role = 'executive' then
    select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'full_name',s.full_name,'role',s.role,'job_title',s.job_title,'is_active',s.is_active,
      'capabilities',coalesce((select jsonb_agg(jsonb_build_object('action',g.action,'enabled',g.enabled,'scope',g.scope) order by g.action)
      from private.sales_capabilities g where g.staff_id = s.id),'[]')) order by s.full_name),'[]') into v_staff from public.staff s;
  end if;
  return jsonb_build_object('actor',jsonb_build_object('id',v_actor.id,'full_name',v_actor.full_name,'role',v_actor.role,'job_title',v_actor.job_title),
    'cases',v_cases,'leads',v_leads,'customers',v_customers,'developments',v_catalog,'house_models',v_models,'staff',v_staff,
    'can_catalog',private.sales_allowed('catalog.manage'),'can_website',private.sales_allowed('website.manage'),
    'can_admin',v_actor.role = 'executive');
end $$;

-- Adds is_finished for the case's plot.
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
    'booking_received_cents',private.sales_booking_received(p_case_id)::text,
    'is_finished',(select is_finished from private.sales_units where id=v_case.unit_id),
    'is_taken',exists(select 1 from private.sales_reservations where unit_id=v_case.unit_id and case_id<>p_case_id and released_at is null));
end $$;

-- Only the finished-house check is new.
create or replace function private.sales_record_handover(p_case_id uuid,p_version bigint,p_transfer_date date,p_handover_date date,p_request_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_case private.sales_cases;
  v_today date := (now() at time zone 'Asia/Bangkok')::date;
  v_result jsonb;
  v_payload jsonb := jsonb_build_object('case',p_case_id,'version',p_version,'transfer',p_transfer_date,'handover',p_handover_date);
begin
  v_case := private.sales_lock_case(p_case_id,'contract.sign');
  v_result := private.sales_replay('case.handover',p_request_id,v_payload);
  if v_result is not null then return v_result; end if;
  if v_case.version is distinct from p_version then raise exception using errcode='PT409',message='stale_case'; end if;
  if v_case.brand<>'TARAVILLE' or v_case.status<>'contracted' then raise exception using errcode='22023',message='handover_unavailable'; end if;
  if (p_transfer_date is null and p_handover_date is null) or p_transfer_date>v_today or p_handover_date>v_today then
    raise exception using errcode='22023',message='invalid_handover_date';
  end if;
  if (p_transfer_date is not null or p_handover_date is not null)
    and not exists(select 1 from private.sales_units where id=v_case.unit_id and is_finished) then
    raise exception using errcode='22023',message='house_not_finished';
  end if;
  update private.sales_cases set transfer_date=p_transfer_date,handover_date=p_handover_date where id=p_case_id;
  v_result := private.sales_touch_case(p_case_id,'case.handover',jsonb_build_object(
    'old',jsonb_build_object('transfer_date',v_case.transfer_date,'handover_date',v_case.handover_date),
    'new',jsonb_build_object('transfer_date',p_transfer_date,'handover_date',p_handover_date)));
  return private.sales_remember('case.handover',p_request_id,v_payload,v_result);
end $$;

-- Transfer fee and meters are instalment rows of their own kind, kept out of the house price and the booking credit.
alter table private.sales_instalments add column charge_kind text not null default 'house' check (charge_kind in ('house','transfer'));
alter table private.sales_documents drop constraint sales_documents_kind_check;
alter table private.sales_documents add constraint sales_documents_kind_check check (kind in ('summary','booking','quotation','contract',
  'amendment','invoice','receipt','refund','closeout','settlement'));

-- Only house rows can be amended; the contract price is their sum.
create or replace function private.sales_amend_contract(p_case_id uuid,p_version bigint,p_rows jsonb,p_reason text,p_agreement_text text,
  p_work_changed boolean,p_evidence_path text,p_request_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_case private.sales_cases; v_doc private.sales_documents; v_inst private.sales_instalments; v_invoice private.sales_invoices;
  v_old jsonb; v_row jsonb; v_gross bigint; v_credit bigint; v_total numeric := 0; v_net bigint; v_delta bigint;
  v_result jsonb; v_count integer; v_payload jsonb := jsonb_build_object('case',p_case_id,'version',p_version,'rows',p_rows,
    'reason',p_reason,'agreement_text',p_agreement_text,'work_changed',p_work_changed,'evidence',p_evidence_path);
begin
  v_case := private.sales_lock_case(p_case_id,'contract.amend');
  v_result := private.sales_replay('contract.amend',p_request_id,v_payload); if v_result is not null then return v_result; end if;
  if v_case.version is distinct from p_version then raise exception using errcode='PT409',message='stale_case'; end if;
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
end $$;

-- Credits go to house rows only.
create or replace function private.sales_apply_credits(p_case_id uuid,p_agreement_id uuid) returns void
language plpgsql security definer set search_path='' as $$
declare v_inst record; v_payment record; v_needed bigint; v_available bigint; v_applied bigint; v_kind text;
begin
  select case brand when 'BAAN_KUNAPAP' then 'design_fee' else 'booking' end into v_kind from private.sales_cases where id=p_case_id;
  for v_inst in select id,credit_cents from private.sales_instalments where case_id=p_case_id and is_active and charge_kind='house' order by position desc,id loop
    v_needed := v_inst.credit_cents;
    for v_payment in select coalesce(root_id,id) root_id from private.sales_payments
      where case_id=p_case_id and kind=v_kind and voided_at is null order by confirmed_at,id loop
      exit when v_needed=0;
      v_available := greatest(0,(private.sales_payment_totals(v_payment.root_id)->>'free_cents')::bigint
        -(private.sales_payment_totals(v_payment.root_id)->>'reserved_refund_cents')::bigint);
      v_applied := least(v_needed,v_available);
      if v_applied>0 then
        insert into private.sales_credits(case_id,root_payment_id,instalment_id,agreement_id,amount_cents,created_by)
          values(p_case_id,v_payment.root_id,v_inst.id,p_agreement_id,v_applied,auth.uid());
        v_needed := v_needed-v_applied;
      end if;
    end loop;
    if v_needed<>0 then raise exception using errcode='22023',message='credit_exceeds_available_money'; end if;
  end loop;
end $$;

-- Adds charge_kind to each row.
create or replace function private.sales_agreement_detail(p_case_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_result jsonb; v_docs jsonb; v_rows jsonb;
begin
  perform private.sales_require('financial.view',p_case_id);
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'kind',kind,'state',state,'number',number,'revision',revision,
    'payload',payload,'evidence_path',evidence_path,'version',version,'parent_id',parent_id,'customer_snapshot',customer_snapshot,'cancel_reason',cancel_reason) order by created_at,id),'[]') into v_docs
    from private.sales_documents where case_id=p_case_id and kind in ('quotation','contract','amendment','closeout');
  select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'contract_id',s.contract_id,'position',s.position,'label',s.label,
    'charge_kind',s.charge_kind,'gross_cents',s.gross_cents::text,'credit_cents',s.credit_cents::text,'net_cents',(s.gross_cents-s.credit_cents)::text,
    'progress_percent',s.progress_percent,'needs_acceptance',s.needs_acceptance,'accepted_at',s.accepted_at,
    'acceptance_date',s.acceptance_date,'due_date',s.due_date,'acceptance_path',s.acceptance_path,'is_active',s.is_active,'invoice_id',i.id,'invoice_document_id',i.document_id,
    'balance',private.sales_invoice_totals(i.id)) order by s.position,s.id),'[]') into v_rows
    from private.sales_instalments s left join private.sales_invoices i on i.instalment_id=s.id and i.cancelled_at is null
    where s.case_id=p_case_id;
  return jsonb_build_object('documents',v_docs,'instalments',v_rows,'is_settled',
    exists(select 1 from jsonb_array_elements(v_rows) r where (r->>'is_active')::boolean)
    and not exists(select 1 from jsonb_array_elements(v_rows) r where (r->>'is_active')::boolean
      and ((r->'balance'->>'is_active')::boolean is distinct from true
        or (r->'balance'->>'outstanding_cents') is distinct from '0'
        or ((r->>'needs_acceptance')::boolean and r->>'accepted_at' is null)))
    and not exists(select 1 from private.sales_refund_requests where case_id=p_case_id and state in ('pending','approved')));
end $$;

-- Adds the settlement prefix ST.
create or replace function private.sales_new_document(p_case_id uuid,p_kind text,p_state text,p_payload jsonb,
  p_parent_id uuid default null,p_evidence_path text default null,p_document_date date default null)
returns private.sales_documents language plpgsql security definer set search_path = '' as $$
declare v_case private.sales_cases; v_issuer private.sales_issuers; v_doc private.sales_documents;
  v_revision integer; v_prefix text; v_number text; v_synthetic boolean;
begin
  select * into v_case from private.sales_cases where id = p_case_id for update;
  if not found then raise exception using errcode='42501',message='case_unavailable'; end if;
  select * into v_issuer from private.sales_issuers where brand = v_case.brand;
  if not found then raise exception using errcode='22023',message='issuer_configuration_required'; end if;
  select privacy_mode = 'synthetic' into v_synthetic from public.leads where id = v_case.lead_id;
  select coalesce(max(revision),0) + 1 into v_revision from private.sales_documents where case_id = p_case_id and kind = p_kind;
  v_prefix := case p_kind when 'quotation' then 'Q' when 'contract' then 'C' when 'invoice' then 'I'
    when 'receipt' then 'R' when 'refund' then 'RF' when 'amendment' then 'A' when 'booking' then 'B'
    when 'summary' then 'SU' when 'settlement' then 'ST' when 'closeout' then 'CL' end;
  if p_state <> 'draft' then v_number := private.sales_number(v_case.brand,v_prefix); end if;
  insert into private.sales_documents(case_id,kind,number,revision,state,document_date,parent_id,payload,customer_snapshot,issuer_snapshot,
    evidence_path,finalized_by,finalized_at,created_by)
  values(p_case_id,p_kind,v_number,v_revision,p_state,coalesce(p_document_date,(now() at time zone 'Asia/Bangkok')::date),p_parent_id,
    p_payload || jsonb_build_object('is_synthetic',coalesce(v_synthetic,false) or v_issuer.is_synthetic),v_case.customer_snapshot,
    jsonb_build_object('legal_name',v_issuer.legal_name,'address',v_issuer.address,'tax_id',v_issuer.tax_id,
      'contact',v_issuer.contact,'version',v_issuer.version,'brand',v_case.brand),p_evidence_path,
    case when p_state = 'draft' then null else auth.uid() end,case when p_state = 'draft' then null else now() end,auth.uid())
    returning * into v_doc;
  return v_doc;
end $$;

-- The unbilled balance row: the last active house row of the signed contract.
create function private.sales_balance_row(p_case_id uuid) returns private.sales_instalments
language sql stable security definer set search_path='' as $$
  select i.* from private.sales_instalments i where i.case_id=p_case_id and i.is_active and i.charge_kind='house'
  order by i.position desc limit 1
$$;

-- Moves part of the balance into a new down payment; the contract total does not change.
create function private.sales_add_down_payment(p_case_id uuid,p_version bigint,p_amount_cents text,p_request_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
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
    or exists(select 1 from private.sales_documents where case_id=p_case_id and kind='settlement' and state='issued') then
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
end $$;

-- Sets the transfer-day amount. It can be set again until any of its rows or the balance is billed; the previous one is undone first.
create function private.sales_set_transfer_amount(p_case_id uuid,p_version bigint,p_transfer_fee_cents text,p_meter_cents text,
  p_freebies_difference_cents text,p_note text,p_request_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_case private.sales_cases; v_balance private.sales_instalments; v_old private.sales_documents; v_fee bigint; v_meter bigint;
  v_diff bigint; v_price bigint; v_top integer; v_house bigint; v_doc private.sales_documents; v_result jsonb;
  v_payload jsonb := jsonb_build_object('case',p_case_id,'version',p_version,'fee',p_transfer_fee_cents,'meter',p_meter_cents,
    'difference',p_freebies_difference_cents,'note',p_note);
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
  if v_fee is null or v_meter is null or v_balance.gross_cents+v_diff<v_balance.credit_cents then
    raise exception using errcode='22023',message='invalid_transfer_amount';
  end if;
  select max(position) into v_top from private.sales_instalments where contract_id=v_balance.contract_id;
  if v_top>98 then raise exception using errcode='22023',message='invalid_transfer_amount'; end if;
  update private.sales_instalments set gross_cents=v_balance.gross_cents+v_diff where id=v_balance.id;
  insert into private.sales_instalments(case_id,contract_id,position,label,gross_cents,needs_acceptance,charge_kind)
    select p_case_id,v_balance.contract_id,v_top+n,label,amount,false,'transfer'
    from (values(1,'ค่าโอนกรรมสิทธิ์',v_fee),(2,'ค่ามิเตอร์น้ำและไฟฟ้า',v_meter)) charge(n,label,amount) where amount>0;
  v_price := v_case.net_price_cents+v_diff;
  update private.sales_cases set list_price_cents=v_price,promotion_price_cents=null,discount_cents=0 where id=p_case_id;
  select coalesce(sum(case when i.id is null then s.gross_cents-s.credit_cents
    else (private.sales_invoice_totals(i.id)->>'outstanding_cents')::bigint end),0) into v_house
    from private.sales_instalments s left join private.sales_invoices i on i.instalment_id=s.id and i.cancelled_at is null
    where s.case_id=p_case_id and s.is_active and s.charge_kind='house';
  v_doc := private.sales_new_document(p_case_id,'settlement','issued',jsonb_build_object(
    'house_price_cents',v_price::text,'house_outstanding_cents',v_house::text,
    'transfer_fee_cents',v_fee::text,'meter_cents',v_meter::text,'freebies_difference_cents',v_diff::text,
    'total_due_cents',(v_house+v_fee+v_meter)::text,'note',coalesce(btrim(p_note),'')));
  v_result := private.sales_touch_case(p_case_id,'transfer.amount',jsonb_build_object('document_id',v_doc.id))
    || jsonb_build_object('document_id',v_doc.id);
  return private.sales_remember('transfer.amount',p_request_id,v_payload,v_result);
end $$;

create function public.sales_add_down_payment(p_case_id uuid,p_version bigint,p_amount_cents text,p_request_id uuid)
returns jsonb language sql security invoker set search_path='' as $$
  select private.sales_add_down_payment(p_case_id,p_version,p_amount_cents,p_request_id)
$$;
create function public.sales_set_transfer_amount(p_case_id uuid,p_version bigint,p_transfer_fee_cents text,p_meter_cents text,
  p_freebies_difference_cents text,p_note text,p_request_id uuid)
returns jsonb language sql security invoker set search_path='' as $$
  select private.sales_set_transfer_amount(p_case_id,p_version,p_transfer_fee_cents,p_meter_cents,p_freebies_difference_cents,p_note,p_request_id)
$$;
revoke all on function private.sales_balance_row(uuid),private.sales_add_down_payment(uuid,bigint,text,uuid),
  public.sales_add_down_payment(uuid,bigint,text,uuid),private.sales_set_transfer_amount(uuid,bigint,text,text,text,text,uuid),
  public.sales_set_transfer_amount(uuid,bigint,text,text,text,text,uuid) from public,anon,authenticated;
grant execute on function private.sales_add_down_payment(uuid,bigint,text,uuid),public.sales_add_down_payment(uuid,bigint,text,uuid),
  private.sales_set_transfer_amount(uuid,bigint,text,text,text,text,uuid),public.sales_set_transfer_amount(uuid,bigint,text,text,text,text,uuid)
  to authenticated;

-- Adds isHouseFinished and hasSettlement.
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
      'isHouseFinished',exists(select 1 from private.sales_cases c join private.sales_units u on u.id=c.unit_id where c.id=f.id and u.is_finished),
      'hasSettlement',exists(select 1 from private.sales_documents d where d.case_id=f.id and d.kind='settlement' and d.state='issued'),
      'isBookingPaid',coalesce((f.summary->>'booking_cents')::numeric>0
        and private.sales_booking_received(f.id)>=(f.summary->>'booking_cents')::numeric,false),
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

-- The dashboard's received total leaves out transfer fee and meter money.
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
    select c as sale,c.id,c.code,c.status,c.brand,coalesce(c.customer_snapshot->>'full_name','') customer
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
    select i.id,c.id case_id,c.code,c.customer,c.brand,s.label,i.due_date,
      (b.balance->>'outstanding_cents')::numeric outstanding,'contract' group_key,i.document_id
    from cases c join private.sales_invoices i on i.case_id=c.id
    join private.sales_instalments s on s.id=i.instalment_id and s.is_active
    cross join lateral (select private.sales_invoice_totals(i.id) balance) b
    where c.status<>'cancelled' and i.cancelled_at is null and i.due_date<=v_today+7
      and (b.balance->>'is_active')::boolean and (b.balance->>'outstanding_cents')::numeric>0
    union all
    select i.id,c.id,c.code,c.customer,c.brand,i.label,i.due_date,i.amount_cents-p.received,'design',i.document_id
    from cases c join private.sales_design_invoices i on i.case_id=c.id
    join private.sales_documents d on d.id=i.document_id and d.state='issued'
    cross join lateral (
      select coalesce(sum(p.amount_cents-(private.sales_payment_totals(coalesce(p.root_id,p.id))->>'refunded_cents')::numeric),0) received
      from private.sales_payment_requests r join private.sales_payments p on p.request_id=r.id
      where r.design_invoice_id=i.id and p.voided_at is null
    ) p
    where i.cancelled_at is null and i.due_date<=v_today+7 and private.sales_can_collect_design(c.sale)
      and i.amount_cents>p.received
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

commit;
