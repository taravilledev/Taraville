begin;

-- A Taraville row with nothing left to pay counts as paid without a zero-baht invoice: the booking row, whose money already has its
-- receipt, or a row agreed at zero. It gets a balance of its own; is_settled and the next step then follow from it.
-- If an amended contract makes money due again, the row needs an invoice as before. BAAN_KUNAPAP keeps its credit summary bill.
create function private.sales_nothing_due_balance(p_instalment_id uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('net_cents','0','allocated_cents','0','outstanding_cents','0','is_active',true)
  from private.sales_instalments s join private.sales_cases c on c.id=s.case_id
  where s.id=p_instalment_id and c.brand='TARAVILLE' and s.credit_cents=s.gross_cents and not s.needs_acceptance
$$;
revoke all on function private.sales_nothing_due_balance(uuid) from public,anon,authenticated;

-- Patched in place, as in 20261102175102: 20261229100000_taraville_down_plan also redefines sales_agreement_detail.
do $$
declare v_definition text; v_old text;
begin
  v_definition := pg_get_functiondef('private.sales_agreement_detail(uuid)'::regprocedure);
  v_old := '''balance'',private.sales_invoice_totals(i.id)';
  if position(v_old in v_definition)=0 then raise exception 'Unexpected agreement detail definition'; end if;
  execute replace(v_definition,v_old,
    '''balance'',case when i.id is null then private.sales_nothing_due_balance(s.id) else private.sales_invoice_totals(i.id) end');

  select pg_get_functiondef(p.oid) into strict v_definition from pg_proc p
    where p.proname='sales_case_facts' and p.pronamespace='private'::regnamespace;
  v_old := 'or i.r->>''invoice_id'' is null or';
  if position(v_old in v_definition)=0 then raise exception 'Unexpected case facts definition'; end if;
  execute replace(v_definition,v_old,'or i.r->>''balance'' is null or');
end $$;

commit;
