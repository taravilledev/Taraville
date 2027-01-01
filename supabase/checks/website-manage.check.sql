-- Disposable local PostgreSQL ONLY, after all migrations (supabase db reset on the local stack). Every write is rolled back.
-- Website content phase 3 (ADR 0078 §6-§7): the website.manage action, who may hold it, what a holder reaches, and the website-media bucket.
\set ON_ERROR_STOP on
begin;
do $$ begin
  if current_user <> 'postgres' then raise exception 'Run in the disposable local database as postgres'; end if;
end $$;

create function pg_temp.expect_error(p_sql text, p_state text, p_message text default null)
returns void language plpgsql as $$
declare v_state text; v_message text;
begin
  begin
    execute p_sql;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_message = message_text;
    if v_state <> p_state or (p_message is not null and v_message <> p_message) then
      raise exception 'Unexpected failure: [%] %, wanted [%] % for %', v_state, v_message, p_state, p_message, p_sql;
    end if;
    return;
  end;
  raise exception 'Expected failure [%] % but operation succeeded: %', p_state, p_message, p_sql;
end $$;
create function pg_temp.as_user(p_id text) returns void language sql as $$
  select set_config('request.jwt.claim.sub', p_id, true)
$$;

-- ADR 0080 (round 2): website.manage is NOT in the Staff default; an Executive grants it per person (scope all only).
-- 1 Staff granted below, 2 Executive, 3 Staff on defaults only, 4 Staff with an explicit website.manage = false row
insert into auth.users(id) values
 ('97000000-0000-4000-a000-000000000001'), ('97000000-0000-4000-a000-000000000002'), ('97000000-0000-4000-a000-000000000003'),
 ('97000000-0000-4000-a000-000000000004');
insert into public.staff(id, full_name, role, is_active) values
 ('97000000-0000-4000-a000-000000000001', 'Web Staff Holder', 'sale', true),
 ('97000000-0000-4000-a000-000000000002', 'Web Executive', 'executive', true),
 ('97000000-0000-4000-a000-000000000003', 'Web Staff Default', 'sale', true),
 ('97000000-0000-4000-a000-000000000004', 'Web Staff Off', 'sale', true)
on conflict (id) do update set full_name = excluded.full_name, role = excluded.role, is_active = excluded.is_active;

set local role authenticated;

-- Granting rules: executive only; scope all only.
select pg_temp.as_user('97000000-0000-4000-a000-000000000001');
do $$ begin
  perform pg_temp.expect_error($q$select public.sales_set_capability('97000000-0000-4000-a000-000000000001', 'website.manage', 'all', true, gen_random_uuid())$q$,
    '42501', 'executive_required');
end $$;
select pg_temp.as_user('97000000-0000-4000-a000-000000000002');
do $$ begin
  perform pg_temp.expect_error($q$select public.sales_set_capability('97000000-0000-4000-a000-000000000001', 'website.manage', 'own', true, gen_random_uuid())$q$,
    '22023', 'website_scope_all_only');
  perform pg_temp.expect_error($q$select public.sales_set_capability('97000000-0000-4000-a000-000000000001', 'website.nope', 'all', true, gen_random_uuid())$q$,
    '23514');
  perform public.sales_set_capability('97000000-0000-4000-a000-000000000001', 'website.manage', 'all', true, gen_random_uuid());
  perform public.sales_set_capability('97000000-0000-4000-a000-000000000004', 'website.manage', 'all', false, gen_random_uuid());
end $$;
reset role;
do $$ begin
  perform pg_temp.expect_error($q$insert into private.sales_capabilities(staff_id, action, enabled, scope, changed_by)
    values ('97000000-0000-4000-a000-000000000003', 'website.manage', true, 'own', '97000000-0000-4000-a000-000000000002')$q$, '23514');
end $$;
set local role authenticated;

-- Who holds it: Executive by default; Staff only when granted; a switched-off row and the plain Staff default hold nothing.
select pg_temp.as_user('97000000-0000-4000-a000-000000000003');
do $$ begin
  if (public.sales_bootstrap()->>'can_website')::boolean then raise exception 'Staff must not hold website.manage by default'; end if;
end $$;
select pg_temp.as_user('97000000-0000-4000-a000-000000000002');
do $$ begin
  if not (public.sales_bootstrap()->>'can_website')::boolean then raise exception 'Executive must hold website.manage by default'; end if;
end $$;
select pg_temp.as_user('97000000-0000-4000-a000-000000000004');
do $$ begin
  if (public.sales_bootstrap()->>'can_website')::boolean then raise exception 'A switched-off row must close website.manage'; end if;
end $$;
-- website.manage alone does not let the holder change the catalog's core fields.
select pg_temp.as_user('97000000-0000-4000-a000-000000000002');
select public.sales_set_capability('97000000-0000-4000-a000-000000000001', 'catalog.manage', 'all', false, gen_random_uuid());
select pg_temp.as_user('97000000-0000-4000-a000-000000000001');
do $$ declare v_b jsonb := public.sales_bootstrap();
begin
  if not (v_b->>'can_website')::boolean or (v_b->>'can_catalog')::boolean or (v_b->>'can_admin')::boolean then
    raise exception 'Holder without catalog.manage flags wrong: %', v_b - 'developments';
  end if;
  if jsonb_typeof(v_b->'developments') <> 'array' then raise exception 'Catalog must load for the holder'; end if;
  perform pg_temp.expect_error($q$select public.sales_save_development(null, null, 'Web dev', null, '{}'::jsonb, null, true, gen_random_uuid())$q$, '42501');
end $$;

-- Bucket: public, jpeg/png/webp, 5 MB. Only holders add objects; nobody updates; anon cannot list or write.
reset role;
do $$ begin
  if not exists(select 1 from storage.buckets where id = 'website-media' and public and file_size_limit = 5242880
    and allowed_mime_types = array['image/jpeg','image/png','image/webp']) then raise exception 'website-media bucket settings wrong'; end if;
  if (select count(*) from storage.buckets where id in ('sales-evidence','stock-evidence') and public) <> 0 then
    raise exception 'Evidence buckets must stay private';
  end if;
end $$;
set local role authenticated;
select pg_temp.as_user('97000000-0000-4000-a000-000000000001');
insert into storage.objects(bucket_id, name, owner_id) values ('website-media', 'check/holder.png', '97000000-0000-4000-a000-000000000001');
select pg_temp.as_user('97000000-0000-4000-a000-000000000003');
do $$ begin
  perform pg_temp.expect_error($q$insert into storage.objects(bucket_id, name, owner_id) values ('website-media', 'check/default.png', '97000000-0000-4000-a000-000000000003')$q$, '42501');
end $$;
-- The holder, and without a WHERE: nobody can list this bucket, so one that names the object would find nothing whatever the update policy says.
select pg_temp.as_user('97000000-0000-4000-a000-000000000001');
do $$ declare v_n int;
begin
  update storage.objects set metadata = '{}';
  get diagnostics v_n = row_count;
  if v_n <> 0 then raise exception 'Update must be refused'; end if;
end $$;
-- Delete is refused by the restrictive policy through the Storage API; Postgres blocks direct deletes itself (see the HTTP check).
select pg_temp.as_user('97000000-0000-4000-a000-000000000004');
do $$ begin
  perform pg_temp.expect_error($q$insert into storage.objects(bucket_id, name, owner_id) values ('website-media', 'check/off.png', '97000000-0000-4000-a000-000000000004')$q$, '42501');
end $$;
reset role;
set local role anon;
do $$ begin
  perform pg_temp.expect_error($q$insert into storage.objects(bucket_id, name) values ('website-media', 'check/anon.png')$q$, '42501');
  if (select count(*) from storage.objects where bucket_id = 'website-media') <> 0 then raise exception 'anon must not list website-media'; end if;
end $$;

reset role;
do $$ begin raise notice 'PASS: website.manage defaults, grants, holder scope, website-media policies'; end $$;
rollback;
