begin;

-- ADR 0087 phase 4: cancelling a Taraville sale is one step. Refund all or no refund can stand in for the retained amount, the plot is released
-- in the same transaction, and a sale with a recorded transfer date cannot be cancelled.
drop function public.sales_close_case(uuid,bigint,text,text,text,text,uuid);
drop function private.sales_close_case(uuid,bigint,text,text,text,text,uuid);

create function private.sales_close_case(p_case_id uuid,p_version bigint,p_retained_cents text,p_reason text,p_agreement_text text,
  p_evidence_path text,p_request_id uuid,p_refund boolean default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_case private.sales_cases; v_doc private.sales_documents; v_retained bigint; v_received numeric; v_reserved numeric; v_affected jsonb; v_result jsonb;
  v_payload jsonb := jsonb_build_object('case',p_case_id,'version',p_version,'retained',p_retained_cents,'reason',p_reason,
    'agreement_text',p_agreement_text,'evidence',p_evidence_path,'refund',p_refund);
begin
  v_case := private.sales_lock_case(p_case_id,'contract.cancel');
  v_result := private.sales_replay('case.closeout',p_request_id,v_payload); if v_result is not null then return v_result; end if;
  if v_case.version is distinct from p_version then raise exception using errcode='PT409',message='stale_case'; end if;
  v_received := private.sales_case_money(p_case_id);
  -- ADR 0087: refund all (retain 0) or no refund (retain everything received) instead of an amount. A recorded transfer cannot be cancelled.
  if v_case.brand='TARAVILLE' and v_case.transfer_date is not null then
    raise exception using errcode='22023',message='transfer_already_recorded';
  end if;
  v_retained := case when p_refund is null then private.sales_money(p_retained_cents) when p_refund then 0 else greatest(v_received,0)::bigint end;
  if v_case.status='cancelled' or v_retained is null or v_received>9223372036854775807
    or length(btrim(coalesce(p_reason,''))) not between 1 and 1000
    or length(btrim(coalesce(p_agreement_text,''))) not between 1 and 100000 then raise exception using errcode='22023',message='invalid_closeout'; end if;
  perform private.sales_check_evidence(p_case_id,p_evidence_path,'agreement');
  select coalesce(sum(amount_cents),0) into v_reserved from private.sales_refund_requests where case_id=p_case_id and state in ('pending','approved');
  if v_reserved>greatest(0,v_received-v_retained) then raise exception using errcode='22023',message='closeout_conflicts_with_pending_refunds'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',i.id,'document_id',i.document_id,'balance',private.sales_invoice_totals(i.id)) order by i.id),'[]')
    into v_affected from private.sales_invoices i where i.case_id=p_case_id and i.cancelled_at is null;
  v_doc := private.sales_new_document(p_case_id,'closeout','signed',jsonb_build_object('reason',p_reason,'agreement_text',p_agreement_text,
    'retained_cents',v_retained::text,'received_cents',v_received::text,'remaining_cents',greatest(0,v_retained-v_received)::text,
    'refund_due_cents',greatest(0,v_received-v_retained)::text,'replaces_invoices',v_affected),null,p_evidence_path);
  perform private.sales_reverse_credits(p_case_id,v_doc.id);
  update private.sales_documents set state='cancelled',cancelled_by=auth.uid(),cancelled_at=now(),cancel_reason=left(p_reason,1000),version=version+1
    where id in (select document_id from private.sales_invoices where case_id=p_case_id and cancelled_at is null);
  update private.sales_invoices set cancelled_at=now() where case_id=p_case_id and cancelled_at is null;
  update private.sales_instalments set is_active=false where case_id=p_case_id;
  update private.sales_payment_requests set state='rejected',version=version+1 where case_id=p_case_id and state='pending';
  update private.sales_cases set status='cancelled' where id=p_case_id;
  -- The plot is free to reserve again at once.
  update private.sales_reservations set released_at=now(),released_by=auth.uid(),release_reason=left(btrim(p_reason),1000)
    where case_id=p_case_id and released_at is null and v_case.brand='TARAVILLE';
  v_result := private.sales_touch_case(p_case_id,'case.closeout',jsonb_build_object('document_id',v_doc.id)) || jsonb_build_object('document_id',v_doc.id);
  return private.sales_remember('case.closeout',p_request_id,v_payload,v_result);
end $$;
create function public.sales_close_case(p_case_id uuid,p_version bigint,p_retained_cents text,p_reason text,p_agreement_text text,
  p_evidence_path text,p_request_id uuid,p_refund boolean default null) returns jsonb language sql security invoker set search_path='' as $$
  select private.sales_close_case(p_case_id,p_version,p_retained_cents,p_reason,p_agreement_text,p_evidence_path,p_request_id,p_refund) $$;
revoke all on function private.sales_close_case(uuid,bigint,text,text,text,text,uuid,boolean),
  public.sales_close_case(uuid,bigint,text,text,text,text,uuid,boolean) from public,anon,authenticated;
grant execute on function private.sales_close_case(uuid,bigint,text,text,text,text,uuid,boolean),
  public.sales_close_case(uuid,bigint,text,text,text,text,uuid,boolean) to authenticated;

notify pgrst,'reload schema';
commit;
