begin;

-- ADR 0091: the "waiting for the customer" box shows when each open invoice is due.
do $$
declare
  v_definition text := pg_get_functiondef('private.sales_agreement_detail(uuid)'::regprocedure);
  v_old constant text := '''can_cancel_invoice'',';
begin
  if (length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old)<>1 then
    raise exception 'Unexpected definition of private.sales_agreement_detail'; end if;
  execute replace(v_definition,v_old,'''invoice_due_date'',i.due_date,'||v_old);
end $$;

commit;
