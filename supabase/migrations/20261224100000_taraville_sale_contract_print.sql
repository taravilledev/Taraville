begin;
-- ADR 0089: the printed Taraville sale contract.

-- Plot and project facts printed on the reservation and sale contracts (ADR 0088), built in one place so both agree.
create function private.sales_property_facts(p_unit_id uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('deed_no',coalesce(u.details->>'deed_no',''),'house_no',coalesce(u.details->>'house_no',''),
    'moo',coalesce(u.details->>'moo',''),'land_area',coalesce(u.details->>'land_area',''),'location',d.location,
    'land_price_per_wah_cents',d.land_price_per_wah_cents::text)
  from private.sales_units u join private.sales_developments d on d.id=u.development_id where u.id=p_unit_id
$$;
revoke all on function private.sales_property_facts(uuid) from public,anon,authenticated;

-- Uses the shared facts helper; the rest is the 20261223100000 definition.
create or replace function private.sales_confirm_reservation(p_case_id uuid,p_version bigint,p_summary_id uuid,p_has_id_card boolean,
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
    'summary_number',v_summary.number,'has_id_card',true,'has_house_registration',true,
    'property',private.sales_property_facts(v_case.unit_id)),p_summary_id);
  update private.sales_documents set state='cancelled',cancelled_by=auth.uid(),cancelled_at=now(),
    cancel_reason='ถูกแทนที่โดย '||v_doc.number,version=version+1
    where case_id=p_case_id and kind='booking' and state='issued' and id<>v_doc.id;
  v_result := private.sales_touch_case(p_case_id,'reservation.confirm',jsonb_build_object('unit_id',v_case.unit_id,'document_id',v_doc.id))
    || jsonb_build_object('document_id',v_doc.id);
  return private.sales_remember('reservation.confirm',p_request_id,v_payload,v_result);
end $$;

-- The signed contract also keeps the plot and project facts it printed; the rest is the 20261219100000 definition.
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
  v_received := private.sales_booking_received(p_case_id);
  if v_received<0 or v_received>v_booked then raise exception using errcode='22023',message='booking_credit_exceeds_agreement'; end if;
  if v_booked<=0 or v_received<v_booked then raise exception using errcode='22023',message='full_booking_money_required'; end if;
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
    'schedule',v_rows,'unit_id',v_case.unit_id,'summary',v_summary.payload,
    'property',private.sales_property_facts(v_case.unit_id)),p_summary_id,p_evidence_path);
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

-- The current summary also gives its down-payment instalment count, so signing starts from the printed count; the rest is the 20261220100000 definition.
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
      'total_cents',s.payload->>'total_cents','booking_cents',s.payload->>'booking_cents',
      'down_count',s.payload->'down_count') from private.sales_current_summary(p_case_id) s),
    'booking_contract_id',(select b.id from private.sales_current_booking(p_case_id) b),
    'booking_received_cents',private.sales_booking_received(p_case_id)::text,
    'is_finished',(select is_finished from private.sales_units where id=v_case.unit_id),
    'is_taken',exists(select 1 from private.sales_reservations where unit_id=v_case.unit_id and case_id<>p_case_id and released_at is null));
end $$;

-- What the sale contract will print if signed now: the current summary, plot and project facts, customer and company (ADR 0089 decision 1).
-- Volatile: the permission check locks rows, which a read-only (stable) call cannot.
create function private.sales_property_contract_preview(p_case_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_case private.sales_cases; v_summary private.sales_documents; v_issuer private.sales_issuers;
begin
  perform private.sales_require('financial.view',p_case_id);
  select * into v_case from private.sales_cases where id=p_case_id;
  if not found or v_case.brand<>'TARAVILLE' or v_case.status<>'reserved' then
    raise exception using errcode='22023',message='property_contract_unavailable';
  end if;
  select * into v_summary from private.sales_current_summary(p_case_id);
  if not found then raise exception using errcode='22023',message='current_summary_required'; end if;
  select * into v_issuer from private.sales_issuers where brand='TARAVILLE';
  return jsonb_build_object('case_id',v_case.id,'document_date',(now() at time zone 'Asia/Bangkok')::date,'summary',v_summary.payload,
    'property',private.sales_property_facts(v_case.unit_id),'customer_snapshot',v_case.customer_snapshot,
    'issuer',jsonb_build_object('legal_name',coalesce(v_issuer.legal_name,''),'address',coalesce(v_issuer.address,''),
      'tax_id',coalesce(v_issuer.tax_id,''),'signer_name',coalesce(v_issuer.signer_name,'')),
    'contract_text',coalesce(v_issuer.contract_text,''));
end $$;
create function public.sales_property_contract_preview(p_case_id uuid) returns jsonb
language sql security invoker set search_path='' as $$ select private.sales_property_contract_preview(p_case_id) $$;
revoke all on function private.sales_property_contract_preview(uuid),public.sales_property_contract_preview(uuid) from public,anon,authenticated;
grant execute on function private.sales_property_contract_preview(uuid),public.sales_property_contract_preview(uuid) to authenticated;

commit;
