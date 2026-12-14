begin;
-- The case page says what the outstanding money is for; before the sale contract that is the contract-day amount of the current summary.
-- The rest is the 20261224100000 definition.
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
      'down_count',s.payload->'down_count',
      'contract_cents',s.payload->>'contract_cents','contract_date',s.payload->>'contract_date') from private.sales_current_summary(p_case_id) s),
    'booking_contract_id',(select b.id from private.sales_current_booking(p_case_id) b),
    'booking_received_cents',private.sales_booking_received(p_case_id)::text,
    'is_finished',(select is_finished from private.sales_units where id=v_case.unit_id),
    'is_taken',exists(select 1 from private.sales_reservations where unit_id=v_case.unit_id and case_id<>p_case_id and released_at is null));
end $$;

commit;
