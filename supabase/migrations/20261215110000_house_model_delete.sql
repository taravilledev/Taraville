-- ADR 0084 (amends ADR 0079 §4): a House Model that nothing uses can be deleted together with its web content.
-- Any row that still references the model (a Plot, a Sales Case, or a table added later) blocks the delete through its foreign key.
-- The deleted rows are kept in sales_events. Uploaded images stay in website-media, as they do when removed from a page (ADR 0078 §7).
-- Additive: no existing function is replaced. Apply before the code. Rollback: drop public/private.sales_delete_house_model.
begin;
create function private.sales_delete_house_model(p_id uuid,p_expected_version bigint,p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_row private.sales_house_models; v_web private.sales_web_house_models; v_result jsonb;
  v_payload jsonb := jsonb_build_object('id',p_id,'version',p_expected_version);
begin
  perform private.sales_require('catalog.manage');
  v_result := private.sales_replay('house_model.delete',p_request_id,v_payload);
  if v_result is not null then return v_result; end if;
  select * into v_row from private.sales_house_models where id = p_id for update;
  if not found then raise exception using errcode='22023',message='house_model_unavailable'; end if;
  if p_expected_version is distinct from v_row.version then raise exception using errcode='PT409',message='stale_house_model'; end if;
  delete from private.sales_web_house_models where house_model_id = p_id returning * into v_web;
  -- Deleting a web page is website work; raising here undoes the delete above.
  if found and not private.sales_allowed('website.manage') then
    raise exception using errcode='42501',message='house_model_has_web_page';
  end if;
  begin
    delete from private.sales_house_models where id = p_id;
  exception when foreign_key_violation then
    raise exception using errcode='22023',message='house_model_in_use';
  end;
  insert into private.sales_events(actor_id,action,detail) values(auth.uid(),'house_model.delete',
    jsonb_build_object('id',p_id,'model',to_jsonb(v_row),'web',case when v_web.house_model_id is not null then to_jsonb(v_web) end));
  return private.sales_remember('house_model.delete',p_request_id,v_payload,jsonb_build_object('id',p_id));
end $$;
create function public.sales_delete_house_model(p_id uuid,p_expected_version bigint,p_request_id uuid)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.sales_delete_house_model(p_id,p_expected_version,p_request_id)
$$;
revoke all on function private.sales_delete_house_model(uuid,bigint,uuid),public.sales_delete_house_model(uuid,bigint,uuid) from public,anon,authenticated;
grant execute on function private.sales_delete_house_model(uuid,bigint,uuid),public.sales_delete_house_model(uuid,bigint,uuid) to authenticated;
commit;
