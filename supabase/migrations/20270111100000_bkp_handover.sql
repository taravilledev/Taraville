-- ADR 0097 (changes ADR 0076 for BKP): Baan Kunapap records the day the house is handed over, and an executive closes a project of either brand after it.
-- Apply before the code that uses it. No row changes: projects already closed stay closed, one that is paid up needs its day recorded before it can be closed.
begin;

-- The land-office transfer stays Taraville only.
alter table private.sales_cases drop constraint sales_cases_handover_brand;
alter table private.sales_cases add constraint sales_cases_handover_brand check (brand = 'TARAVILLE' or transfer_date is null);

create or replace function private.sales_record_handover(p_case_id uuid, p_version bigint, p_transfer_date date, p_handover_date date, p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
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
  if v_case.status<>'contracted' then raise exception using errcode='22023',message='handover_unavailable'; end if;
  if (p_transfer_date is null and p_handover_date is null) or p_transfer_date>v_today or p_handover_date>v_today
    or (v_case.brand='BAAN_KUNAPAP' and p_transfer_date is not null) then
    raise exception using errcode='22023',message='invalid_handover_date';
  end if;
  -- The house is finished when Taraville marks the plot so, and when every stage of a Baan Kunapap contract is accepted. The money may still be owed.
  if v_case.brand='TARAVILLE' and not exists(select 1 from private.sales_units where id=v_case.unit_id and is_finished) then
    raise exception using errcode='22023',message='house_not_finished';
  end if;
  if v_case.brand='BAAN_KUNAPAP' and exists(select 1 from private.sales_instalments
    where case_id=p_case_id and is_active and needs_acceptance and accepted_at is null) then
    raise exception using errcode='22023',message='work_not_accepted';
  end if;
  update private.sales_cases set transfer_date=p_transfer_date,handover_date=p_handover_date where id=p_case_id;
  v_result := private.sales_touch_case(p_case_id,'case.handover',jsonb_build_object(
    'old',jsonb_build_object('transfer_date',v_case.transfer_date,'handover_date',v_case.handover_date),
    'new',jsonb_build_object('transfer_date',p_transfer_date,'handover_date',p_handover_date)));
  return private.sales_remember('case.handover',p_request_id,v_payload,v_result);
end $$;

create or replace function private.sales_complete_case(p_case_id uuid, p_version bigint, p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.staff := private.sales_actor();
  v_case private.sales_cases;
  v_result jsonb;
  v_payload jsonb := jsonb_build_object('case',p_case_id,'version',p_version);
begin
  if v_actor.role<>'executive' then raise exception using errcode='42501',message='executive_required'; end if;
  select * into v_case from private.sales_cases where id=p_case_id for update;
  if not found then raise exception using errcode='42501',message='case_unavailable'; end if;
  v_result := private.sales_replay('case.complete',p_request_id,v_payload);
  if v_result is not null then return v_result; end if;
  if v_case.version is distinct from p_version then raise exception using errcode='PT409',message='stale_case'; end if;
  if v_case.status<>'contracted' or v_case.handover_date is null
    or (private.sales_agreement_detail(p_case_id)->>'is_settled')::boolean is not true then
    raise exception using errcode='22023',message='case_not_completable';
  end if;
  update private.sales_cases set status='completed' where id=p_case_id;
  v_result := private.sales_touch_case(p_case_id,'case.complete',jsonb_build_object('brand',v_case.brand));
  return private.sales_remember('case.complete',p_request_id,v_payload,v_result);
end $$;
commit;
