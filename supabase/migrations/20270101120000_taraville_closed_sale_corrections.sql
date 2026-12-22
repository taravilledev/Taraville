begin;

-- A closed Taraville sale is fully paid, but correcting a receipt can reopen what it covered. The transfer day and the
-- down payments must take that money back, as an invoiced instalment always did. New invoices still need an open contract.
create or replace function pg_temp.patch(p_function regproc, p_old text, p_new text) returns void language plpgsql as $$
declare v_definition text := pg_get_functiondef(p_function);
begin
  if (length(v_definition)-length(replace(v_definition,p_old,'')))/length(p_old)<>1 then
    raise exception 'Unexpected definition of %',p_function; end if;
  execute replace(v_definition,p_old,p_new);
end $$;

select pg_temp.patch('private.sales_transfer_rows','c.status=''contracted''','c.status in (''contracted'',''completed'')');
select pg_temp.patch('private.sales_validate_payment','v_case.brand<>''TARAVILLE'' or v_case.status<>''contracted'' or p_request.invoice_id is not null',
  'v_case.brand<>''TARAVILLE'' or v_case.status not in (''contracted'',''completed'') or p_request.invoice_id is not null');
select pg_temp.patch('private.sales_issue_transfer_invoice','if not exists(select 1 from private.sales_transfer_rows(p_case_id)) then',
  'if v_case.status<>''contracted'' or not exists(select 1 from private.sales_transfer_rows(p_case_id)) then');

commit;
