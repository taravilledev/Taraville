begin;
-- ADR 0088: facts for the printed Taraville reservation contract.

alter table private.sales_developments add column location jsonb not null default '{}'::jsonb,
  add column land_price_per_wah_cents bigint check (land_price_per_wah_cents >= 0);
alter table private.sales_issuers add column signer_name text not null default '';

-- The customer snapshot also takes an ID card number, a birth date and a split address (ADR 0088).
create or replace function private.sales_save_case(p_case_id uuid,p_expected_version bigint,p_input jsonb,p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_case private.sales_cases; v_result jsonb;
  v_payload jsonb := jsonb_build_object('case',p_case_id,'version',p_expected_version,'input',p_input);
  v_snapshot jsonb := p_input->'customer_snapshot'; v_list bigint; v_promotion bigint; v_discount bigint;
begin
  perform private.sales_require('financial.view',p_case_id);
  perform private.sales_require('financial.prepare',p_case_id);
  select * into v_case from private.sales_cases where id = p_case_id for update;
  if not found then raise exception using errcode='42501',message='case_unavailable'; end if;
  v_result := private.sales_replay('case.save',p_request_id,v_payload);
  if v_result is not null then return v_result; end if;
  if p_expected_version is distinct from v_case.version then raise exception using errcode='PT409',message='stale_case'; end if;
  if v_case.status not in ('draft','reserved') then raise exception using errcode='22023',message='signed_amendment_required'; end if;
  if jsonb_typeof(p_input) is distinct from 'object' or octet_length(p_input::text) > 200000
    or not p_input ?& array['list_price_cents','promotion_price_cents','discount_cents','details','customer_snapshot']
    or exists(select 1 from jsonb_object_keys(p_input) k where k not in
      ('list_price_cents','promotion_price_cents','discount_cents','details','customer_snapshot'))
    or jsonb_typeof(p_input->'details') is distinct from 'object'
    or jsonb_typeof(v_snapshot) is distinct from 'object' then
    raise exception using errcode='22023',message='invalid_case_input';
  end if;
  if exists(select 1 from jsonb_each(v_snapshot) x where x.key not in ('full_name','phone','address','nickname','salesperson',
      'id_card_no','birth_date','address_parts') or (x.key <> 'address_parts' and jsonb_typeof(x.value) <> 'string'))
    or (v_snapshot ? 'address_parts' and (jsonb_typeof(v_snapshot->'address_parts') <> 'object'
      or exists(select 1 from jsonb_each(v_snapshot->'address_parts') a where a.key not in
        ('house_no','moo','soi','road','subdistrict','district','province') or jsonb_typeof(a.value) <> 'string' or length(a.value #>> '{}') > 200)))
    or coalesce(v_snapshot->>'id_card_no','') !~ '^([0-9]{13})?$'
    or (coalesce(v_snapshot->>'birth_date','') <> '' and (v_snapshot->>'birth_date' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
      or not pg_input_is_valid(v_snapshot->>'birth_date','date') or (v_snapshot->>'birth_date')::date not between '1900-01-01' and current_date))
    or length(btrim(coalesce(v_snapshot->>'full_name',''))) not between 1 and 200
    or length(coalesce(v_snapshot->>'phone','')) > 80 or length(coalesce(v_snapshot->>'address','')) > 2000
    or length(coalesce(v_snapshot->>'nickname','')) > 200 or length(coalesce(v_snapshot->>'salesperson','')) > 200 then
    raise exception using errcode='22023',message='invalid_customer_snapshot';
  end if;
  v_list := private.sales_money(p_input->>'list_price_cents');
  v_promotion := private.sales_money(p_input->>'promotion_price_cents');
  v_discount := coalesce(private.sales_money(p_input->>'discount_cents'),0);
  if v_discount > coalesce(v_promotion,v_list) then raise exception using errcode='22023',message='discount_exceeds_price'; end if;
  if v_case.brand='BAAN_KUNAPAP' and exists(select 1 from private.sales_documents
    where case_id=p_case_id and kind='contract' and state in ('draft','awaiting_signature','signed'))
    and (v_list is distinct from v_case.list_price_cents or v_promotion is distinct from v_case.promotion_price_cents
      or v_discount is distinct from v_case.discount_cents) then
    raise exception using errcode='22023',message='contract_price_bound_to_quotation'; end if;
  update private.sales_cases set customer_snapshot = v_snapshot,details = p_input->'details',
    list_price_cents = v_list,promotion_price_cents = v_promotion,discount_cents = v_discount,
    version = version + 1,updated_at = now() where id = p_case_id returning * into v_case;
  insert into private.sales_events(case_id,actor_id,action,detail) values(p_case_id,auth.uid(),'case.save',jsonb_build_object('version',v_case.version));
  return private.sales_remember('case.save',p_request_id,v_payload,jsonb_build_object('id',v_case.id,'version',v_case.version));
end $$;

-- Takes the project location and the land price per square wah; the parameters change, so the old signature is dropped.
drop function public.sales_save_development(uuid,bigint,text,text,boolean,uuid);
drop function private.sales_save_development(uuid,bigint,text,text,boolean,uuid);
create function private.sales_save_development(p_id uuid,p_expected_version bigint,p_name text,p_address text,p_location jsonb,p_land_price_per_wah_cents text,
  p_is_active boolean,p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_row private.sales_developments; v_result jsonb;
  v_payload jsonb := jsonb_build_object('id',p_id,'version',p_expected_version,'name',p_name,'address',p_address,'location',p_location,
    'land_price',p_land_price_per_wah_cents,'active',p_is_active);
begin
  perform private.sales_require('catalog.manage');
  v_result := private.sales_replay('development.save',p_request_id,v_payload);
  if v_result is not null then return v_result; end if;
  if jsonb_typeof(p_location) is distinct from 'object' or exists(select 1 from jsonb_each(p_location) a where a.key not in
      ('soi','road','subdistrict','district','province') or jsonb_typeof(a.value) <> 'string' or length(a.value #>> '{}') > 200) then
    raise exception using errcode='22023',message='invalid_development_location';
  end if;
  if p_id is null then
    if p_expected_version is not null then raise exception using errcode='22023',message='invalid_version'; end if;
    insert into private.sales_developments(name,address,location,land_price_per_wah_cents,is_active,created_by)
      values(btrim(p_name),coalesce(p_address,''),p_location,private.sales_money(p_land_price_per_wah_cents),p_is_active,auth.uid()) returning * into v_row;
  else
    select * into v_row from private.sales_developments where id = p_id for update;
    if not found then raise exception using errcode='22023',message='development_unavailable'; end if;
    if p_expected_version is distinct from v_row.version then raise exception using errcode='PT409',message='stale_development'; end if;
    update private.sales_developments set name = btrim(p_name),address = coalesce(p_address,''),location = p_location,
      land_price_per_wah_cents = private.sales_money(p_land_price_per_wah_cents),is_active = p_is_active,version = version + 1
      where id = p_id returning * into v_row;
  end if;
  insert into private.sales_events(actor_id,action,detail) values(auth.uid(),'development.save',jsonb_build_object('id',v_row.id));
  return private.sales_remember('development.save',p_request_id,v_payload,jsonb_build_object('id',v_row.id,'version',v_row.version));
end $$;
create function public.sales_save_development(p_id uuid,p_expected_version bigint,p_name text,p_address text,p_location jsonb,
  p_land_price_per_wah_cents text,p_is_active boolean,p_request_id uuid)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.sales_save_development(p_id,p_expected_version,p_name,p_address,p_location,p_land_price_per_wah_cents,p_is_active,p_request_id)
$$;
revoke all on function private.sales_save_development(uuid,bigint,text,text,jsonb,text,boolean,uuid),public.sales_save_development(uuid,bigint,text,text,jsonb,text,boolean,uuid) from public,anon,authenticated;
grant execute on function private.sales_save_development(uuid,bigint,text,text,jsonb,text,boolean,uuid),public.sales_save_development(uuid,bigint,text,text,jsonb,text,boolean,uuid) to authenticated;

-- Adds the project location and land price to each project; the rest is the 20261220100000 definition.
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
    select coalesce(jsonb_agg(jsonb_build_object('id',d.id,'name',d.name,'address',d.address,'location',d.location,
      'land_price_per_wah_cents',d.land_price_per_wah_cents::text,'is_active',d.is_active,'version',d.version,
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

-- Saves the person who signs for the company; the rest is the 20261122130000 definition.
create or replace function private.sales_save_issuer(p_brand text,p_version bigint,p_input jsonb,p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_actor public.staff := private.sales_actor(); v_row private.sales_issuers;
  v_payload jsonb := jsonb_build_object('brand',p_brand,'version',p_version,'input',p_input); v_result jsonb;
begin
  if v_actor.role <> 'executive' then raise exception using errcode='42501',message='executive_required'; end if;
  v_result := private.sales_replay('issuer.save',p_request_id,v_payload);
  if v_result is not null then return v_result; end if;
  if p_brand is null or p_brand not in ('BAAN_KUNAPAP','TARAVILLE') or p_input is null
    or jsonb_typeof(p_input) <> 'object' or exists(select 1 from jsonb_object_keys(p_input) k
      where k not in ('legal_name','address','tax_id','contact','contract_text','is_synthetic','contract_text_approved','signer_name'))
    or length(coalesce(p_input->>'signer_name','')) > 200
    or (p_input ? 'is_synthetic' and jsonb_typeof(p_input->'is_synthetic') is distinct from 'boolean')
    or (p_input ? 'contract_text_approved' and jsonb_typeof(p_input->'contract_text_approved') is distinct from 'boolean')
    or (p_input->'contract_text_approved' = 'true'::jsonb and length(btrim(coalesce(p_input->>'contract_text',''))) = 0) then
    raise exception using errcode='22023',message='invalid_issuer';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('sales.issuer.' || p_brand,0));
  select * into v_row from private.sales_issuers where brand=p_brand for update;
  if p_version is distinct from coalesce(v_row.version,0) then raise exception using errcode='PT409',message='stale_issuer'; end if;
  insert into private.sales_issuers(brand,legal_name,address,tax_id,contact,contract_text,is_synthetic,contract_text_approved,signer_name,updated_by)
  values(p_brand,btrim(p_input->>'legal_name'),btrim(p_input->>'address'),coalesce(p_input->>'tax_id',''),
    coalesce(p_input->>'contact',''),coalesce(p_input->>'contract_text',''),false,coalesce((p_input->>'contract_text_approved')::boolean,false),
    btrim(coalesce(p_input->>'signer_name','')),v_actor.id)
  on conflict(brand) do update set legal_name=excluded.legal_name,address=excluded.address,tax_id=excluded.tax_id,
    contact=excluded.contact,contract_text=excluded.contract_text,contract_text_approved=excluded.contract_text_approved,
    signer_name=excluded.signer_name,
    version=private.sales_issuers.version+1,updated_by=v_actor.id,updated_at=now() returning * into v_row;
  insert into private.sales_events(actor_id,action,detail) values(v_actor.id,'issuer.save',jsonb_build_object('brand',p_brand,'version',v_row.version));
  return private.sales_remember('issuer.save',p_request_id,v_payload,jsonb_build_object('version',v_row.version));
end $$;

-- The issuer snapshot also carries the signer name; the rest is the 20261220100000 definition.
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
      'contact',v_issuer.contact,'signer_name',v_issuer.signer_name,'version',v_issuer.version,'brand',v_case.brand),p_evidence_path,
    case when p_state = 'draft' then null else auth.uid() end,case when p_state = 'draft' then null else now() end,auth.uid())
    returning * into v_doc;
  return v_doc;
end $$;

-- The reservation contract also keeps the plot and project facts it was issued with; the rest is the 20261218100000 definition.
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
    'property',(select jsonb_build_object('deed_no',coalesce(u.details->>'deed_no',''),'house_no',coalesce(u.details->>'house_no',''),
      'moo',coalesce(u.details->>'moo',''),'land_area',coalesce(u.details->>'land_area',''),'location',d.location,
      'land_price_per_wah_cents',d.land_price_per_wah_cents::text)
      from private.sales_units u join private.sales_developments d on d.id=u.development_id where u.id=v_case.unit_id)),p_summary_id);
  update private.sales_documents set state='cancelled',cancelled_by=auth.uid(),cancelled_at=now(),
    cancel_reason='ถูกแทนที่โดย '||v_doc.number,version=version+1
    where case_id=p_case_id and kind='booking' and state='issued' and id<>v_doc.id;
  v_result := private.sales_touch_case(p_case_id,'reservation.confirm',jsonb_build_object('unit_id',v_case.unit_id,'document_id',v_doc.id))
    || jsonb_build_object('document_id',v_doc.id);
  return private.sales_remember('reservation.confirm',p_request_id,v_payload,v_result);
end $$;

commit;
