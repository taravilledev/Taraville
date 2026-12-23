-- ADR 0092: quotations and contracts of a free-design case say so. The mark is taken from the design plan until the paper
-- leaves draft, then stays with the paper, so a later package change never rewrites an issued one.
begin;

create function private.sales_mark_free_design() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.kind in ('quotation','contract') and new.payload->'design_fee_separate'='true'::jsonb
    and (tg_op='INSERT' or old.state='draft') then
    new.payload := new.payload - 'design_fee_free';
    if exists(select 1 from private.sales_design_plans where case_id=new.case_id and total_cents=0) then
      new.payload := new.payload || '{"design_fee_free":true}'::jsonb;
    end if;
  end if;
  return new;
end $$;
revoke all on function private.sales_mark_free_design() from public,anon,authenticated;
create trigger sales_mark_free_design before insert or update of payload,state on private.sales_documents
  for each row execute function private.sales_mark_free_design();

commit;
