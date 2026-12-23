-- ADR 0094: project payments without a supplier bill, posted to the cost ledger, and the construction cost summary reads.
-- Additive for the previous release except is_labour, which only sales_executive_summary (replaced here) read. Apply before the code.
begin;

-- The company's six books, in one place: projects.cost_company and project_payments.tax_bill_company.
create domain private.company_code as text constraint company_code_known
  check (value in ('BAAN_KUNAPAP','THARNTHONG','RUANGKIT_GROUP','RUANGKIT_LEASING','THARAVILLE_JURISTIC','SAPTHARALAND'));

-- 1. Cost group and account code of a sub-type. The flag becomes the group.
alter table private.stock_expense_categories
  add column cost_group text not null default 'other' constraint stock_expense_categories_group_check check (cost_group in ('labour','material','other')),
  add column account_code text constraint stock_expense_categories_code_check check (account_code ~ '^[0-9]{5}(-[0-9]{1,2})?$');
create unique index stock_expense_categories_account_code_idx on private.stock_expense_categories (account_code);
-- The existing labour row keeps its label (an Executive may have renamed it) and stands for 51043-9.
update private.stock_expense_categories set cost_group = 'labour', account_code = '51043-9' where is_labour;

-- 2. The customer's account codes. A label that already exists takes the code and group.
insert into private.stock_expense_categories (account_code, label, cost_group) values
  ('51043', 'ค่าก่อสร้าง-ค่างวด', 'labour'),
  ('51091', 'ค่าต่อเติม', 'labour'),
  ('51030', 'ค่าถมดิน', 'labour'),
  ('51021', 'ค่าเจาะเสาเข็ม', 'labour'),
  ('51022', 'ค่าปรับดิน', 'labour'),
  ('51043-1', 'ค่าก่อสร้าง-วัสดุ', 'material'),
  ('51097', 'ค่าวัสดุสิ้นเปลือง', 'material'),
  ('51001', 'ค่าที่ดิน', 'other'),
  ('51010', 'ค่าที่ดินพร้อมสิ่งปลูกสร้าง', 'other'),
  ('51011', 'ค่ารื้อถอน', 'other'),
  ('51012', 'ค่าแบ่งแยกรังวัด', 'other'),
  ('51013', 'ค่าจัดสรร', 'other'),
  ('51020', 'พัฒนาที่ดินและสาธารณูปโภค', 'other'),
  ('51031-1', 'กำแพงกั้นดิน-ซ่อมแซม', 'other'),
  ('51031-2', 'ค่ารั้ว', 'other'),
  ('51031-9', 'กำแพงกั้นดิน-อื่นๆ', 'other'),
  ('51032', 'ค่าทำถนน', 'other'),
  ('51032-1', 'ค่าเชื่อมทาง', 'other'),
  ('51033', 'ค่าท่อระบายน้ำ', 'other'),
  ('51033-1', 'ค่าบ่อบำบัด', 'other'),
  ('51034', 'ค่าบ่อพักน้ำ', 'other'),
  ('51035', 'ค่าไฟฟ้าชั่วคราว', 'other'),
  ('51036', 'ค่าน้ำประปาชั่วคราว', 'other'),
  ('51037', 'ค่าขยายเขตไฟฟ้า', 'other'),
  ('51038', 'ค่าท่อเมนประปา', 'other'),
  ('51039', 'ค่าป้ายประตูหน้าโครงการ', 'other'),
  ('51040', 'ค่าจัดสวน', 'other'),
  ('51041', 'ค่าเขียนแบบ', 'other'),
  ('51041-1', 'ค่าสถาปนิก', 'other'),
  ('51042', 'ค่าขออนุญาตก่อสร้าง', 'other'),
  ('51043-2', 'ค่าก่อสร้าง-อื่นๆ', 'other'),
  ('51044', 'ค่าขอบ้านเลขที่', 'other'),
  ('51045', 'ค่าธรรมเนียมในการโอน', 'other'),
  ('51046', 'ค่าไฟฟ้าโครงการ', 'other'),
  ('51047', 'ค่าน้ำประปาโครงการ', 'other'),
  ('51048', 'ค่ารายการคำนวณ/ควบคุมวิศวกร', 'other'),
  ('51049', 'ค่าสำนักงานชั่วคราว', 'other'),
  ('51049-1', 'ค่าบ้านตัวอย่าง', 'other'),
  ('51050', 'ค่ามิเตอร์ไฟฟ้า', 'other'),
  ('51051', 'ค่ามิเตอร์น้ำประปา', 'other'),
  ('51052', 'ค่ามิเตอร์ไฟฟ้าชั่วคราว', 'other'),
  ('51053', 'ค่ามิเตอร์น้ำประปาชั่วคราว', 'other'),
  ('51054', 'ค่าที่ปรึกษาโครงการ', 'other'),
  ('51055', 'ค่าน้ำบาดาล', 'other'),
  ('51059', 'ค่าค้ำประกันสาธารณูปโภค', 'other'),
  ('51060', 'ค่าคลับเฮาส์/สระว่ายน้ำ', 'other'),
  ('51061', 'ค่ากล้องวงจรปิด', 'other'),
  ('51070', 'ค่ารักษาความปลอดภัย', 'other'),
  ('51071', 'ค่าตำรวจ', 'other'),
  ('51090', 'ค่าซ่อมแซมโครงการ', 'other'),
  ('51092', 'ค่ากำจัดปลวก', 'other'),
  ('51093', 'ค่าประเมิน', 'other'),
  ('51095', 'ค่าเบี้ยประกัน', 'other'),
  ('51096', 'ค่าชดเชยความเสียหาย', 'other'),
  ('51098', 'ค่าสูบน้ำ', 'other'),
  ('51099', 'คชจ.อื่นๆโครงการ', 'other'),
  ('61011', 'ค่าส่งเสริมการขาย', 'other')
on conflict (lower(btrim(label))) do update set account_code = excluded.account_code, cost_group = excluded.cost_group;

-- 3. Company and type of a Project.
alter table public.projects
  add column cost_kind text constraint projects_cost_kind_check check (cost_kind in ('development','customer_house')),
  add column cost_company private.company_code,
  add constraint projects_development_company check (cost_kind is distinct from 'development' or cost_company is not null);

-- 4. Payments without a supplier bill. Never edited: a mistake is reversed and recorded again.
-- One change is allowed, once: a payment recorded as waiting (is_paid false) is settled with its paid date.
create table private.project_payments (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id),
  plot_id uuid references private.stock_project_plots(id),
  expense_category_id uuid not null references private.stock_expense_categories(id),
  payee text not null check (length(btrim(payee)) between 1 and 200),
  detail text check (length(detail) between 1 and 500),
  claimed_on date not null,
  is_paid boolean not null default true,
  paid_on date check (paid_on is null or is_paid), -- empty on a paid row: paid on the claim date
  settled_at timestamptz, -- only on a row that was recorded as waiting
  settled_by uuid references public.staff(id),
  net_cents bigint not null check (net_cents > 0),
  withheld_cents bigint not null default 0 check (withheld_cents >= 0),
  gross_cents bigint not null generated always as (net_cents + withheld_cents) stored,
  tax_bill_company private.company_code,
  created_by uuid not null references public.staff(id),
  created_at timestamptz not null default now(),
  request_id uuid not null,
  reversed_at timestamptz,
  reversed_by uuid references public.staff(id),
  reverse_reason text check (length(reverse_reason) between 1 and 500),
  unique (created_by, request_id),
  check ((settled_at is null) = (settled_by is null) and (settled_at is null or paid_on is not null)),
  check ((reversed_at is null) = (reversed_by is null) and (reversed_at is null) = (reverse_reason is null))
);
create index project_payments_project_idx on private.project_payments (project_id, claimed_on);
alter table private.project_payments enable row level security;
revoke all on private.project_payments from public, anon, authenticated;

-- 5. A cost row of kind expense comes from a bill line or from a payment, never both.
alter table private.stock_cost_rows add column payment_id uuid references private.project_payments(id);
do $$ declare v_name text;
begin
  select conname into strict v_name from pg_constraint
  where conrelid = 'private.stock_cost_rows'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%bill_line_id IS NOT NULL%';
  execute format('alter table private.stock_cost_rows drop constraint %I', v_name);
end $$;
alter table private.stock_cost_rows
  add constraint stock_cost_rows_expense_source check (kind <> 'expense' or num_nonnulls(bill_line_id, payment_id) = 1),
  add constraint stock_cost_rows_payment_shape check (payment_id is null or (kind = 'expense' and bill_line_id is null and project_id is not null));
create index stock_cost_rows_payment_idx on private.stock_cost_rows (payment_id) where payment_id is not null;

-- ADR 0085 summary by group: same body as 20261216100000, only the three cost sums and the having clause change.
create or replace function private.sales_executive_summary(p_from date, p_to date) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_result jsonb;
begin
  if (private.sales_actor()).role <> 'executive' then
    raise exception using errcode='42501', message='executive_required';
  end if;
  if p_from > p_to then
    raise exception using errcode='22023', message='invalid_date_range';
  end if;

  with cases as materialized (
    select c.id,c.code,c.status,c.net_price_cents,c.updated_at,c.project_id,
      coalesce(c.customer_snapshot->>'full_name','') customer,s.full_name owner,
      private.sales_financial_detail(c.id) finance,private.sales_agreement_detail(c.id) agreement
    from private.sales_cases c join public.staff s on s.id=c.responsible_id where c.brand='BAAN_KUNAPAP'
  ), movements as (
    select p.case_id,p.amount_cents,p.paid_date from private.sales_payments p join cases c on c.id=p.case_id
    where p.voided_at is null
    union all
    select p.case_id,-p.amount_cents,p.paid_date from private.sales_payouts p join cases c on c.id=p.case_id
  ), totals as (
    select case_id,sum(amount_cents) received_total,
      sum(amount_cents) filter (where (p_from is null or paid_date>=p_from) and (p_to is null or paid_date<=p_to)) received
    from movements group by case_id
  ), costs as (
    -- Reversal rows net a document to zero; a project whose cost is all reversed counts as having none.
    select c.id case_id,jsonb_build_object(
      'material',coalesce(sum(r.pre_vat_cents) filter (where r.kind='material_stock' or e.cost_group='material'),0)::text,
      'labour',coalesce(sum(r.pre_vat_cents) filter (where e.cost_group='labour'),0)::text,
      'other',coalesce(sum(r.pre_vat_cents) filter (where r.kind='expense' and coalesce(e.cost_group,'other')='other'),0)::text) cost
    from cases c join private.stock_cost_rows r on r.project_id=c.project_id
    left join private.stock_expense_categories e on e.id=r.expense_category_id
    group by c.id
    having sum(r.pre_vat_cents)<>0 or coalesce(sum(r.pre_vat_cents) filter (where r.kind='material_stock' or e.cost_group='material'),0)<>0
      or coalesce(sum(r.pre_vat_cents) filter (where e.cost_group='labour'),0)<>0
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',c.id,'code',c.code,'status',c.status,'customer',c.customer,'owner',c.owner,
    'value',case when contract.d is not null then
      (c.net_price_cents::numeric + case when contract.d->'payload'->'design_fee_separate'='true'::jsonb
        then coalesce((c.finance->'design_plan'->>'total_cents')::numeric,0) else 0 end)::text end,
    'received',coalesce(t.received,0)::text,
    'received_total',coalesce(t.received_total,0)::text,
    'cost',k.cost,
    'closeout',case when c.status='cancelled' then coalesce(private.sales_closeout_detail(c.id)->>'remaining_cents','0') else '0' end,
    -- Reuse detail balances and expose only fields required by the shared collection renderer.
    'finance',c.finance - array['pending','payments','documents','design_plan'] || jsonb_build_object(
      'pending',coalesce((select jsonb_agg((p - 'proof_path') || jsonb_build_object('proof_path',null,'payer_name','','description',''))
        from jsonb_array_elements(c.finance->'pending') p),'[]'::jsonb),
      'payments',coalesce((select jsonb_agg(p || jsonb_build_object('payer_name',''))
        from jsonb_array_elements(c.finance->'payments') p),'[]'::jsonb),
      'documents','[]'::jsonb,'design_plan',case when jsonb_typeof(c.finance->'design_plan')='object'
        then c.finance->'design_plan' || '{"note":""}'::jsonb end),
    'agreement',c.agreement - array['documents','instalments'] || jsonb_build_object(
      'documents',coalesce((select jsonb_agg((item - array['payload','evidence_path','customer_snapshot','parent_id']) ||
          jsonb_build_object('payload',jsonb_strip_nulls(case item->>'kind'
            when 'contract' then jsonb_build_object('design_fee_separate',item->'payload'->'design_fee_separate')
            else jsonb_build_object('price_set',item->'payload'->'price_set','total_cents',item->'payload'->'total_cents') end),
            'evidence_path',null) order by position)
        from jsonb_array_elements(c.agreement->'documents') with ordinality doc(item,position)
        where item->>'kind' in ('contract','quotation')),'[]'::jsonb),
      'instalments',coalesce((select jsonb_agg(r || jsonb_build_object('due_date',coalesce(i.due_date,(r->>'due_date')::date),'acceptance_path',null)
        order by (r->>'position')::integer,r->>'id')
        from jsonb_array_elements(c.agreement->'instalments') r
        left join private.sales_invoices i on i.id=(r->>'invoice_id')::uuid where (r->>'is_active')::boolean),'[]'::jsonb))
    ) order by c.updated_at desc,c.id),'[]'::jsonb)
  into v_result
  from cases c left join totals t on t.case_id=c.id
  left join costs k on k.case_id=c.id
  left join lateral (
    select d from jsonb_array_elements(c.agreement->'documents') d
    where d->>'kind'='contract' and d->>'state' in ('draft','awaiting_signature','signed')
    order by (d->>'revision')::integer desc,d->>'id' limit 1
  ) contract on true;

  return v_result;
end $$;

drop index private.stock_expense_categories_labour_idx;
alter table private.stock_expense_categories drop column is_labour;

-- Rename, deactivate, regroup and recode stay Executive only. A null group or code keeps the stored value (the catalog screen sends neither);
-- an empty code clears it.
drop function public.stock_save_expense_category(uuid, text, boolean, uuid);
drop function private.stock_save_expense_category(uuid, text, boolean, uuid);
create function private.stock_save_expense_category(p_id uuid, p_label text, p_is_active boolean, p_request_id uuid,
  p_cost_group text default null, p_account_code text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.staff := private.stock_actor();
  v_category private.stock_expense_categories;
  v_label text := nullif(btrim(p_label), '');
  v_group text;
  v_code text;
  v_constraint text;
  v_payload jsonb := jsonb_build_object('id', p_id, 'label', p_label, 'is_active', p_is_active, 'cost_group', p_cost_group, 'account_code', p_account_code);
  v_result jsonb;
begin
  if p_id is not null then
    select * into v_category from private.stock_expense_categories where id = p_id for update;
  end if;
  if v_actor.role <> 'executive' then raise exception using errcode = '42501', message = 'executive_required'; end if;
  if p_id is not null and v_category.id is null then raise exception using errcode = '42501', message = 'catalog_item_unavailable'; end if;
  v_result := private.sales_replay('stock.expense_category.save', p_request_id, v_payload);
  if v_result is not null then return v_result; end if;
  v_group := coalesce(p_cost_group, v_category.cost_group, 'other');
  v_code := case when p_account_code is null then v_category.account_code else nullif(btrim(p_account_code), '') end;
  if v_label is null or length(v_label) > 100 or p_is_active is null or v_group not in ('labour','material','other') then
    raise exception using errcode = '22023', message = 'invalid_expense_category';
  end if;
  if v_code !~ '^[0-9]{5}(-[0-9]{1,2})?$' then raise exception using errcode = '22023', message = 'invalid_account_code'; end if;
  begin
    if p_id is null then
      insert into private.stock_expense_categories (label, is_active, cost_group, account_code, created_by)
      values (v_label, p_is_active, v_group, v_code, v_actor.id) returning * into v_category;
    else
      update private.stock_expense_categories set label = v_label, is_active = p_is_active, cost_group = v_group, account_code = v_code
      where id = p_id returning * into v_category;
    end if;
  exception when unique_violation then
    get stacked diagnostics v_constraint = constraint_name;
    if v_constraint = 'stock_expense_categories_account_code_idx' then
      raise exception using errcode = '23505', message = 'duplicate_account_code';
    end if;
    raise exception using errcode = '23505', message = 'duplicate_expense_category';
  end;
  insert into private.sales_events (actor_id, action, detail) values (v_actor.id, 'stock.expense_category.save',
    jsonb_build_object('entity', 'expense_category', 'entity_id', v_category.id, 'label', v_label, 'is_active', p_is_active,
      'cost_group', v_group, 'account_code', v_code));
  return private.sales_remember('stock.expense_category.save', p_request_id, v_payload, jsonb_build_object('id', v_category.id));
end $$;

-- Anyone who may record a payment may add a sub-type (ADR 0094 decision 6). Insert only.
create function private.stock_add_expense_sub_type(p_label text, p_cost_group text, p_account_code text, p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.staff := private.stock_actor();
  v_label text := nullif(btrim(p_label), '');
  v_code text := nullif(btrim(p_account_code), '');
  v_payload jsonb := jsonb_build_object('label', p_label, 'cost_group', p_cost_group, 'account_code', p_account_code);
  v_result jsonb;
  v_constraint text;
  v_id uuid;
begin
  if not (private.sales_allowed('stock.receive') and private.sales_allowed('stock.cost_view')) then
    raise exception using errcode = '42501', message = 'sales_permission_denied';
  end if;
  v_result := private.sales_replay('stock.expense_category.add', p_request_id, v_payload);
  if v_result is not null then return v_result; end if;
  if v_label is null or length(v_label) > 100 or p_cost_group is null or p_cost_group not in ('labour','material','other') then
    raise exception using errcode = '22023', message = 'invalid_expense_category';
  end if;
  if v_code !~ '^[0-9]{5}(-[0-9]{1,2})?$' then raise exception using errcode = '22023', message = 'invalid_account_code'; end if;
  begin
    insert into private.stock_expense_categories (label, cost_group, account_code, created_by)
    values (v_label, p_cost_group, v_code, v_actor.id) returning id into v_id;
  exception when unique_violation then
    get stacked diagnostics v_constraint = constraint_name;
    if v_constraint = 'stock_expense_categories_account_code_idx' then
      raise exception using errcode = '23505', message = 'duplicate_account_code';
    end if;
    raise exception using errcode = '23505', message = 'duplicate_expense_category';
  end;
  insert into private.sales_events (actor_id, action, detail) values (v_actor.id, 'stock.expense_category.add',
    jsonb_build_object('entity', 'expense_category', 'entity_id', v_id, 'label', v_label, 'cost_group', p_cost_group, 'account_code', v_code));
  return private.sales_remember('stock.expense_category.add', p_request_id, v_payload, jsonb_build_object('id', v_id));
end $$;

-- Same body as 20261129110000 plus cost_kind and cost_company.
create or replace function private.stock_project_options(p_search text default null, p_include_cancelled boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.staff := private.stock_actor();
  v_search text := nullif(lower(btrim(p_search)), '');
  v_result jsonb;
begin
  if not private.sales_allowed('stock.view') then
    raise exception using errcode = '42501', message = 'sales_permission_denied';
  end if;
  if coalesce(p_include_cancelled, false) and v_actor.role <> 'executive' then
    raise exception using errcode = '42501', message = 'executive_required';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', p.id, 'code', p.code, 'site_name', p.site_name, 'location', p.location, 'status', p.status,
      'origin', p.origin, 'version', p.version, 'cost_kind', p.cost_kind, 'cost_company', p.cost_company,
      -- Every plot with its flag (decided 2026-11-29): the Project page reactivates; bill and issue pickers keep active ones.
      'plots', coalesce((select jsonb_agg(jsonb_build_object('id', pl.id, 'name', pl.name, 'is_active', pl.is_active)
          order by pl.is_active desc, lower(pl.name), pl.id)
        from private.stock_project_plots pl where pl.project_id = p.id), '[]'::jsonb)
    ) order by p.created_at desc, p.id), '[]'::jsonb) into v_result
  from public.projects p
  where (p.status = 'active' or coalesce(p_include_cancelled, false))
    and (v_search is null or position(v_search in lower(p.code)) > 0 or position(v_search in lower(coalesce(p.site_name, ''))) > 0);
  return v_result;
end $$;

create function private.stock_set_project_cost_info(p_project_id uuid, p_version bigint, p_cost_kind text, p_cost_company text, p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.staff := private.stock_actor();
  v_project public.projects;
  v_payload jsonb := jsonb_build_object('project', p_project_id, 'version', p_version, 'cost_kind', p_cost_kind, 'cost_company', p_cost_company);
  v_result jsonb;
begin
  select * into v_project from public.projects where id = p_project_id for update;
  if not (private.sales_allowed('stock.project.maintain') and private.sales_allowed('stock.view')) then
    raise exception using errcode = '42501', message = 'sales_permission_denied';
  end if;
  if v_project.id is null then raise exception using errcode = '42501', message = 'project_unavailable'; end if;
  v_result := private.sales_replay('stock.project.cost_info', p_request_id, v_payload);
  if v_result is not null then return v_result; end if;
  if p_version is distinct from v_project.version then raise exception using errcode = 'PT409', message = 'stale_project'; end if;
  if v_project.status = 'cancelled' then raise exception using errcode = '22023', message = 'project_cancelled'; end if;
  -- This release books Baan Kunapap only (ADR 0094 decision 10); null is a customer house built under contract.
  if p_cost_kind not in ('development','customer_house') or p_cost_company <> 'BAAN_KUNAPAP'
    or (p_cost_kind = 'development' and p_cost_company is null) or (p_cost_kind is null and p_cost_company is not null) then
    raise exception using errcode = '22023', message = 'invalid_project_cost_info';
  end if;
  update public.projects set cost_kind = p_cost_kind, cost_company = p_cost_company, version = version + 1
  where id = p_project_id returning * into v_project;
  insert into private.sales_events (actor_id, action, detail) values (v_actor.id, 'stock.project.cost_info',
    jsonb_build_object('entity', 'project', 'entity_id', p_project_id, 'cost_kind', p_cost_kind, 'cost_company', p_cost_company));
  return private.sales_remember('stock.project.cost_info', p_request_id, v_payload,
    jsonb_build_object('id', v_project.id, 'version', v_project.version));
end $$;

-- Lock order: the Project (share), the sub-type (share), then the same-payee advisory lock.
create function private.stock_record_project_payment(p_project_id uuid, p_plot_id uuid, p_expense_category_id uuid, p_payee text, p_detail text,
  p_claimed_on date, p_paid_on date, p_net_cents text, p_withheld_cents text, p_tax_bill_company text, p_acknowledge_duplicate boolean,
  p_request_id uuid, p_is_paid boolean default true)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.staff := private.stock_actor();
  v_project public.projects;
  v_payee text := nullif(btrim(p_payee), '');
  v_payee_norm text := lower(regexp_replace(btrim(coalesce(p_payee, '')), '[[:space:]]+', ' ', 'g'));
  v_detail text := nullif(btrim(p_detail), '');
  v_today date := (now() at time zone 'Asia/Bangkok')::date;
  v_net bigint;
  v_withheld bigint;
  v_company private.company_code;
  v_payload jsonb := jsonb_build_object('project', p_project_id, 'plot', p_plot_id, 'category', p_expense_category_id, 'payee', p_payee,
    'detail', p_detail, 'claimed_on', p_claimed_on, 'paid_on', p_paid_on, 'net', p_net_cents, 'withheld', p_withheld_cents,
    'tax_bill_company', p_tax_bill_company, 'acknowledge', p_acknowledge_duplicate, 'is_paid', p_is_paid);
  v_result jsonb;
  v_id uuid;
begin
  if not (private.sales_allowed('stock.receive') and private.sales_allowed('stock.cost_view')) then
    raise exception using errcode = '42501', message = 'sales_permission_denied';
  end if;
  select * into v_project from public.projects where id = p_project_id for share;
  v_result := private.sales_replay('stock.project_payment.record', p_request_id, v_payload);
  if v_result is not null then return v_result; end if;
  if v_project.id is null or v_project.brand <> 'BAAN_KUNAPAP' then raise exception using errcode = '42501', message = 'project_unavailable'; end if;
  if v_project.status <> 'active' then raise exception using errcode = '22023', message = 'project_cancelled'; end if;
  if p_plot_id is not null and not exists (select 1 from private.stock_project_plots where id = p_plot_id and project_id = p_project_id) then
    raise exception using errcode = '22023', message = 'invalid_plot';
  end if;
  perform 1 from private.stock_expense_categories where id = p_expense_category_id and is_active for share;
  if not found then raise exception using errcode = '22023', message = 'invalid_expense_category'; end if;
  if p_is_paid is null or v_payee is null or length(v_payee) > 200 or length(v_detail) > 500
    or coalesce(p_net_cents, '') !~ '^[1-9][0-9]{0,13}$' or coalesce(p_withheld_cents, '0') !~ '^(0|[1-9][0-9]{0,13})$' then
    raise exception using errcode = '22023', message = 'invalid_payment';
  end if;
  v_net := p_net_cents::bigint;
  v_withheld := coalesce(p_withheld_cents, '0')::bigint;
  begin
    v_company := p_tax_bill_company;
  exception when check_violation then
    raise exception using errcode = '22023', message = 'invalid_payment';
  end;
  if p_claimed_on is null or p_claimed_on > v_today or p_paid_on > v_today or (p_paid_on is not null and not p_is_paid) then
    raise exception using errcode = '22023', message = 'invalid_payment_date';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('stock.payment.dup:' || p_project_id::text || ':' || v_payee_norm, 0));
  if not coalesce(p_acknowledge_duplicate, false) and exists (select 1 from private.project_payments x
    where x.project_id = p_project_id and x.reversed_at is null and x.claimed_on = p_claimed_on and x.net_cents = v_net
      and lower(regexp_replace(x.payee, '[[:space:]]+', ' ', 'g')) = v_payee_norm) then
    raise exception using errcode = '22023', message = 'duplicate_project_payment';
  end if;

  insert into private.project_payments (project_id, plot_id, expense_category_id, payee, detail, claimed_on, is_paid, paid_on, net_cents, withheld_cents,
    tax_bill_company, created_by, request_id)
  values (p_project_id, p_plot_id, p_expense_category_id, v_payee, v_detail, p_claimed_on, p_is_paid, p_paid_on, v_net, v_withheld,
    v_company, v_actor.id, p_request_id)
  returning id into v_id;
  -- The ledger holds the amount before withholding: the company also pays the withheld part.
  -- A waiting payment posts too: the work is done, so it is a cost of the Project from now on.
  insert into private.stock_cost_rows (project_id, plot_id, kind, pre_vat_cents, vat_cents, expense_category_id, payment_id)
  values (p_project_id, p_plot_id, 'expense', v_net + v_withheld, 0, p_expense_category_id, v_id);
  insert into private.sales_events (actor_id, action, detail) values (v_actor.id, 'stock.project_payment.record',
    jsonb_build_object('entity', 'project_payment', 'entity_id', v_id, 'project_id', p_project_id, 'net_cents', v_net::text,
      'withheld_cents', v_withheld::text, 'is_paid', p_is_paid, 'duplicate_acknowledged', coalesce(p_acknowledge_duplicate, false)));
  return private.sales_remember('stock.project_payment.record', p_request_id, v_payload, jsonb_build_object('id', v_id));
end $$;

-- Marks a waiting payment as paid, with the same grants as recording one. The ledger does not change.
-- Allowed on a cancelled Project: the debt is still paid.
create function private.stock_settle_project_payment(p_payment_id uuid, p_paid_on date, p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.staff := private.stock_actor();
  v_payment private.project_payments;
  v_payload jsonb := jsonb_build_object('id', p_payment_id, 'paid_on', p_paid_on);
  v_result jsonb;
begin
  if not (private.sales_allowed('stock.receive') and private.sales_allowed('stock.cost_view')) then
    raise exception using errcode = '42501', message = 'sales_permission_denied';
  end if;
  perform 1 from public.projects where id = (select project_id from private.project_payments where id = p_payment_id) for share;
  select * into v_payment from private.project_payments where id = p_payment_id for update;
  v_result := private.sales_replay('stock.project_payment.settle', p_request_id, v_payload);
  if v_result is not null then return v_result; end if;
  if v_payment.id is null then raise exception using errcode = '42501', message = 'payment_unavailable'; end if;
  if v_payment.reversed_at is not null then raise exception using errcode = '22023', message = 'already_reversed'; end if;
  if v_payment.is_paid then raise exception using errcode = '22023', message = 'payment_already_settled'; end if;
  if p_paid_on is null or p_paid_on > (now() at time zone 'Asia/Bangkok')::date then
    raise exception using errcode = '22023', message = 'invalid_payment_date';
  end if;
  update private.project_payments set is_paid = true, paid_on = p_paid_on, settled_at = now(), settled_by = v_actor.id where id = v_payment.id;
  insert into private.sales_events (actor_id, action, detail) values (v_actor.id, 'stock.project_payment.settle',
    jsonb_build_object('entity', 'project_payment', 'entity_id', v_payment.id, 'project_id', v_payment.project_id, 'paid_on', p_paid_on));
  return private.sales_remember('stock.project_payment.settle', p_request_id, v_payload, jsonb_build_object('id', v_payment.id));
end $$;

-- Executive only, like a bill reversal. Allowed on a cancelled Project (a correction).
create function private.stock_reverse_project_payment(p_payment_id uuid, p_reason text, p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.staff := private.stock_actor();
  v_payment private.project_payments;
  v_reason text := nullif(btrim(p_reason), '');
  v_payload jsonb := jsonb_build_object('id', p_payment_id, 'reason', p_reason);
  v_result jsonb;
begin
  if v_actor.role <> 'executive' then raise exception using errcode = '42501', message = 'executive_required'; end if;
  perform 1 from public.projects where id = (select project_id from private.project_payments where id = p_payment_id) for share;
  select * into v_payment from private.project_payments where id = p_payment_id for update;
  v_result := private.sales_replay('stock.project_payment.reverse', p_request_id, v_payload);
  if v_result is not null then return v_result; end if;
  if v_payment.id is null then raise exception using errcode = '42501', message = 'payment_unavailable'; end if;
  if v_payment.reversed_at is not null then raise exception using errcode = '22023', message = 'already_reversed'; end if;
  if v_reason is null or length(v_reason) > 500 then raise exception using errcode = '22023', message = 'invalid_reason'; end if;

  insert into private.stock_cost_rows (project_id, plot_id, kind, pre_vat_cents, vat_cents, expense_category_id, payment_id, reverses_id)
  select project_id, plot_id, kind, -pre_vat_cents, -vat_cents, expense_category_id, payment_id, id
  from private.stock_cost_rows where payment_id = v_payment.id and reverses_id is null;
  update private.project_payments set reversed_at = now(), reversed_by = v_actor.id, reverse_reason = v_reason where id = v_payment.id;
  insert into private.sales_events (actor_id, action, detail) values (v_actor.id, 'stock.project_payment.reverse',
    jsonb_build_object('entity', 'project_payment', 'entity_id', v_payment.id, 'project_id', v_payment.project_id, 'reason', v_reason));
  return private.sales_remember('stock.project_payment.reverse', p_request_id, v_payload, jsonb_build_object('id', v_payment.id));
end $$;

-- What the summary page reads: one line per ledger row still in force (reversed documents and their negating rows are out).
-- amount = what the payee gets, already paid or still waiting: pre_vat + vat - withheld. Bills and issues always count as paid.
create view private.stock_cost_live as
  select c.id, c.project_id, c.created_at,
    case when c.kind = 'material_stock' then 'material' else coalesce(ec.cost_group, 'other') end as cost_group,
    c.expense_category_id, ec.label as category_label, ec.account_code,
    case when pp.id is not null then 'payment' when s.source = 'issue' then 'issue' else 'bill' end as source,
    case when pp.id is not null then pp.id when s.source = 'issue' then s.id else b.id end as doc_id,
    case when pp.id is not null then null when s.source = 'issue' then s.number else b.number end as doc_number,
    case when pp.id is not null then pp.claimed_on when s.source = 'issue' then (s.created_at at time zone 'Asia/Bangkok')::date
      else b.bill_date end as cost_date,
    coalesce(pp.is_paid, true) as is_paid, pp.paid_on, pl.name as plot_name, coalesce(pp.payee, su.name) as payee,
    coalesce(pp.detail, pr.name, case when bl.kind = 'discount' then 'ส่วนลด' end) as detail,
    pp.tax_bill_company::text as tax_bill_company,
    c.pre_vat_cents + c.vat_cents - coalesce(pp.withheld_cents, 0) as amount_cents,
    coalesce(pp.withheld_cents, 0) as withheld_cents,
    c.pre_vat_cents + c.vat_cents as gross_cents
  from private.stock_cost_rows c
  left join private.stock_bill_lines bl on bl.id = c.bill_line_id
  left join private.stock_slip_lines sl on sl.id = c.slip_line_id
  left join private.stock_slips s on s.id = sl.slip_id
  left join private.stock_bills b on b.id = coalesce(c.bill_id, bl.bill_id, s.bill_id)
  left join private.stock_suppliers su on su.id = b.supplier_id
  left join private.project_payments pp on pp.id = c.payment_id
  left join private.stock_products pr on pr.id = c.product_id
  left join private.stock_expense_categories ec on ec.id = c.expense_category_id
  left join private.stock_project_plots pl on pl.id = c.plot_id
  where c.reverses_id is null and not exists (select 1 from private.stock_cost_rows y where y.reverses_id = c.id);
revoke all on private.stock_cost_live from public, anon, authenticated;

-- shortcut: no paging, the BKP project list is small; page it when the page lags.
create function private.stock_cost_projects()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.staff := private.stock_actor();
begin
  if not private.sales_allowed('stock.cost_view') then raise exception using errcode = '42501', message = 'sales_permission_denied'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'code', p.code, 'site_name', p.site_name, 'location', p.location,
      'status', p.status, 'cost_kind', p.cost_kind, 'cost_company', p.cost_company,
      'labour_cents', t.labour::text, 'material_cents', t.material::text, 'other_cents', t.other::text, 'total_cents', t.total::text,
      'unpaid_cents', t.unpaid::text, 'row_count', t.n, 'first_date', t.first_date, 'last_date', t.last_date) order by p.created_at desc, p.id)
    from public.projects p
    cross join lateral (select
        coalesce(sum(x.amount_cents) filter (where x.cost_group = 'labour'), 0) as labour,
        coalesce(sum(x.amount_cents) filter (where x.cost_group = 'material'), 0) as material,
        coalesce(sum(x.amount_cents) filter (where x.cost_group = 'other'), 0) as other,
        coalesce(sum(x.amount_cents), 0) as total,
        coalesce(sum(x.amount_cents) filter (where not x.is_paid), 0) as unpaid,
        count(*) as n, min(x.cost_date) as first_date, max(x.cost_date) as last_date
      from private.stock_cost_live x where x.project_id = p.id) t
    where p.brand = 'BAAN_KUNAPAP'), '[]'::jsonb);
end $$;

-- One Project, or every Project when p_project_id is null. p_payee '' = rows without a payee (issues from own stock).
-- p_from and p_to bound cost_date, the date the months are grouped by. p_unpaid_only narrows the rows, months and payees;
-- groups and sub_types carry both parts, so the page can show paid and waiting side by side.
-- shortcut: totals are summed from every matching ledger row on each call (0.4 s at 100,000 rows), store them when the page lags.
create function private.stock_cost_list(p_project_id uuid default null, p_company text default null, p_kind text default null,
  p_group text default null, p_category_id uuid default null, p_payee text default null, p_search text default null,
  p_from date default null, p_to date default null, p_unpaid_only boolean default false, p_limit integer default 50, p_offset integer default 0)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.staff := private.stock_actor();
  v_search text := nullif(lower(btrim(p_search)), '');
  v_result jsonb;
begin
  if not private.sales_allowed('stock.cost_view') then raise exception using errcode = '42501', message = 'sales_permission_denied'; end if;
  if p_project_id is not null and not exists (select 1 from public.projects where id = p_project_id) then raise exception using errcode = '42501', message = 'project_unavailable'; end if;
  if p_group not in ('labour','material','other') or p_limit is null or p_limit not between 1 and 1000 or p_offset is null or p_offset < 0
    or p_from > p_to or p_unpaid_only is null then
    raise exception using errcode = '22023', message = 'invalid_report_filter';
  end if;

  with a as materialized (
    select x.*, p.code as project_code, p.site_name, p.cost_company::text as cost_company, p.cost_kind
    from private.stock_cost_live x join public.projects p on p.id = x.project_id
    where (p_project_id is null or x.project_id = p_project_id)
      and (p_company is null or p.cost_company = p_company) and (p_kind is null or p.cost_kind = p_kind)
      and (p_from is null or x.cost_date >= p_from) and (p_to is null or x.cost_date <= p_to)),
  f as materialized (
    select * from a where (p_group is null or cost_group = p_group)
      and (p_category_id is null or expense_category_id = p_category_id)
      and (p_payee is null or coalesce(payee, '') = p_payee) and (not p_unpaid_only or not is_paid)
      and (v_search is null or position(v_search in lower(concat_ws(' ', payee, detail, category_label, account_code, plot_name, doc_number, project_code, site_name))) > 0)),
  page as (select * from f order by cost_date desc, created_at desc, id desc limit p_limit offset p_offset)
  select jsonb_build_object(
    'groups', (select jsonb_object_agg(g.name, jsonb_build_object(
        'amount_cents', t.amount::text, 'unpaid_cents', t.unpaid::text, 'withheld_cents', t.withheld::text, 'gross_cents', t.gross::text,
        'count', t.n, 'unpaid_count', t.unpaid_n))
      from unnest(array['labour','material','other']) g(name)
      cross join lateral (select coalesce(sum(amount_cents), 0) as amount, coalesce(sum(amount_cents) filter (where not is_paid), 0) as unpaid,
          coalesce(sum(withheld_cents), 0) as withheld, coalesce(sum(gross_cents), 0) as gross,
          count(*) as n, count(*) filter (where not is_paid) as unpaid_n from a where cost_group = g.name) t),
    'sub_types', coalesce((select jsonb_agg(jsonb_build_object('expense_category_id', s.expense_category_id, 'label', s.category_label,
        'account_code', s.account_code, 'cost_group', s.cost_group, 'amount_cents', s.amount::text, 'unpaid_cents', s.unpaid::text, 'count', s.n, 'unpaid_count', s.unpaid_n)
        order by s.account_code, s.category_label, s.expense_category_id)
      from (select expense_category_id, category_label, account_code, cost_group, sum(amount_cents) as amount, count(*) as n,
          coalesce(sum(amount_cents) filter (where not is_paid), 0) as unpaid, count(*) filter (where not is_paid) as unpaid_n
        from a where expense_category_id is not null and (p_group is null or cost_group = p_group)
        group by expense_category_id, category_label, account_code, cost_group) s), '[]'::jsonb),
    'months', coalesce((select jsonb_agg(jsonb_build_object('month', m.month, 'amount_cents', m.amount::text, 'count', m.n) order by m.month desc)
      from (select to_char(cost_date, 'YYYY-MM') as month, sum(amount_cents) as amount, count(*) as n from f group by 1) m), '[]'::jsonb),
    'payees', coalesce((select jsonb_agg(jsonb_build_object('payee', y.payee, 'amount_cents', y.amount::text, 'count', y.n, 'last_date', y.last_date)
        order by y.amount desc, y.payee)
      from (select payee, sum(amount_cents) as amount, count(*) as n, max(cost_date) as last_date from f group by payee) y), '[]'::jsonb),
    'row_count', (select count(*) from f),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'source', r.source, 'doc_id', r.doc_id, 'doc_number', r.doc_number,
        'project_id', r.project_id, 'project_code', r.project_code, 'site_name', r.site_name, 'cost_company', r.cost_company, 'cost_kind', r.cost_kind,
        'cost_date', r.cost_date, 'is_paid', r.is_paid, 'paid_on', r.paid_on, 'plot_name', r.plot_name, 'cost_group', r.cost_group,
        'category_label', r.category_label, 'account_code', r.account_code, 'payee', r.payee, 'detail', r.detail,
        'tax_bill_company', r.tax_bill_company, 'amount_cents', r.amount_cents::text, 'withheld_cents', r.withheld_cents::text,
        'gross_cents', r.gross_cents::text) order by r.cost_date desc, r.created_at desc, r.id desc) from page r), '[]'::jsonb))
  into v_result;
  return v_result;
end $$;

-- The record form's choices: active sub-types, and payee names already used so the same person is not spelled two ways.
-- stock_catalog stays free of cost fields (every Stock user reads it), so this is its own read.
create function private.stock_payment_choices()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.staff := private.stock_actor();
begin
  if not private.sales_allowed('stock.cost_view') then raise exception using errcode = '42501', message = 'sales_permission_denied'; end if;
  return jsonb_build_object(
    'sub_types', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'label', c.label, 'cost_group', c.cost_group, 'account_code', c.account_code)
        order by c.account_code nulls last, c.label, c.id)
      from private.stock_expense_categories c where c.is_active), '[]'::jsonb),
    'payees', coalesce((select jsonb_agg(y.payee order by y.last_used desc, y.payee)
      from (select payee, max(created_at) as last_used from private.project_payments where reversed_at is null
        group by payee order by 2 desc, 1 limit 300) y), '[]'::jsonb));
end $$;

-- One payment, reversed or not. The list above hides a reversed one; this is where its history stays readable.
create function private.stock_project_payment(p_payment_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.staff := private.stock_actor();
  v_result jsonb;
begin
  if not private.sales_allowed('stock.cost_view') then raise exception using errcode = '42501', message = 'sales_permission_denied'; end if;
  select jsonb_build_object('id', x.id, 'project_id', x.project_id, 'project_code', p.code, 'site_name', p.site_name,
      'cost_company', p.cost_company, 'cost_kind', p.cost_kind, 'plot_name', pl.name, 'cost_group', c.cost_group,
      'category_label', c.label, 'account_code', c.account_code, 'payee', x.payee, 'detail', x.detail,
      'claimed_on', x.claimed_on, 'is_paid', x.is_paid, 'paid_on', x.paid_on,
      'settled_at', x.settled_at, 'settled_by_name', d.full_name, 'net_cents', x.net_cents::text, 'withheld_cents', x.withheld_cents::text,
      'gross_cents', x.gross_cents::text, 'tax_bill_company', x.tax_bill_company, 'created_at', x.created_at, 'created_by_name', s.full_name,
      'reversed_at', x.reversed_at, 'reversed_by_name', r.full_name, 'reverse_reason', x.reverse_reason,
      'can_settle', x.reversed_at is null and not x.is_paid and private.sales_allowed('stock.receive'),
      'can_reverse', x.reversed_at is null and v_actor.role = 'executive')
    into v_result
    from private.project_payments x
    join public.projects p on p.id = x.project_id
    join private.stock_expense_categories c on c.id = x.expense_category_id
    left join private.stock_project_plots pl on pl.id = x.plot_id
    left join public.staff s on s.id = x.created_by
    left join public.staff d on d.id = x.settled_by
    left join public.staff r on r.id = x.reversed_by
    where x.id = p_payment_id;
  if v_result is null then raise exception using errcode = '42501', message = 'payment_unavailable'; end if;
  return v_result;
end $$;

-- Same body as 20261206110000 except opening_required: a bill whose lines all go to a Project needs no opening count (ADR 0094 decision 2).
create or replace function private.stock_confirm_bill(p_id uuid, p_version bigint, p_acknowledge_duplicate boolean, p_late_reason text, p_overrides jsonb, p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.staff := private.stock_actor();
  v_bill private.stock_bills;
  v_settings private.stock_settings;
  v_payload jsonb := jsonb_build_object('id', p_id, 'version', p_version, 'acknowledge', p_acknowledge_duplicate,
    'late_reason', p_late_reason, 'overrides', p_overrides);
  v_result jsonb;
  v_uuid constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  v_pids uuid[];
  v_pids_now uuid[];
  v_project public.projects;
  v_line private.stock_bill_lines;
  v_today date := (now() at time zone 'Asia/Bangkok')::date;
  v_reason text := btrim(p_late_reason);
  v_late boolean := false;
  v_dup boolean := false;
  v_override jsonb;
  v_over_reason text;
  v_candidate boolean;
  v_excluded boolean;
  v_number text;
  v_lot_id uuid;
  v_slip_id uuid;
  v_slip_line_id uuid;
  v_lots integer := 0;
  v_slips integer := 0;
  v_pre numeric;
  v_vat numeric;
begin
  if not (private.sales_allowed('stock.receive') and private.sales_allowed('stock.cost_view')) then
    raise exception using errcode = '42501', message = 'sales_permission_denied';
  end if;
  select * into v_bill from private.stock_bills where id = p_id;
  select coalesce(array_agg(distinct project_id order by project_id), '{}') into v_pids
  from private.stock_bill_lines where bill_id = p_id and project_id is not null;
  if cardinality(v_pids) > 0 and not private.sales_allowed('stock.issue') then
    raise exception using errcode = '42501', message = 'sales_permission_denied';
  end if;
  perform 1 from public.projects where id = any (v_pids) order by id for share;
  select * into v_bill from private.stock_bills where id = p_id for update;
  v_result := private.sales_replay('stock.bill.confirm', p_request_id, v_payload);
  if v_result is not null then return v_result; end if;
  if v_bill.id is null then raise exception using errcode = '42501', message = 'bill_unavailable'; end if;
  if v_bill.state <> 'draft' then raise exception using errcode = '22023', message = 'bill_not_draft'; end if;
  if p_version is distinct from v_bill.version then raise exception using errcode = 'PT409', message = 'stale_bill'; end if;
  select coalesce(array_agg(distinct project_id order by project_id), '{}') into v_pids_now
  from private.stock_bill_lines where bill_id = p_id and project_id is not null;
  if v_pids_now is distinct from v_pids then raise exception using errcode = 'PT409', message = 'stale_bill'; end if;
  select * into v_settings from private.stock_settings for share;

  if v_settings.opening_confirmed_at is null and exists (select 1 from private.stock_bill_lines where bill_id = v_bill.id and project_id is null) then
    raise exception using errcode = '22023', message = 'opening_required';
  end if;
  if v_bill.supplier_id is null or v_bill.supplier_bill_no is null or v_bill.bill_date is null or v_bill.vat_mode is null then
    raise exception using errcode = '22023', message = 'invalid_bill';
  end if;
  if not exists (select 1 from private.stock_suppliers where id = v_bill.supplier_id and is_active) then
    raise exception using errcode = '22023', message = 'invalid_bill_supplier';
  end if;
  if not exists (select 1 from private.stock_bill_lines where bill_id = v_bill.id) then raise exception using errcode = '22023', message = 'empty_bill'; end if;
  if v_bill.bill_date > v_today then raise exception using errcode = '22023', message = 'invalid_bill_date'; end if;
  if exists (select 1 from private.stock_bill_lines l left join private.stock_products p on p.id = l.product_id
    where l.bill_id = v_bill.id and l.kind = 'material' and not p.is_active) then
    raise exception using errcode = '22023', message = 'invalid_bill_product';
  end if;
  if exists (select 1 from private.stock_bill_lines l left join private.stock_expense_categories c on c.id = l.expense_category_id
    where l.bill_id = v_bill.id and l.kind = 'expense' and not c.is_active) then
    raise exception using errcode = '22023', message = 'invalid_expense_category';
  end if;

  -- Projects: active, or the Executive's late post to a Project cancelled since the purchase (ADR 0067 Decision 11).
  for v_project in select * from public.projects where id = any (v_pids) order by id loop
    if v_project.brand <> 'BAAN_KUNAPAP' then raise exception using errcode = '42501', message = 'project_unavailable'; end if;
    if v_project.status <> 'active' then
      if v_actor.role = 'executive' and v_bill.bill_date <= (v_project.cancelled_at at time zone 'Asia/Bangkok')::date
        and length(v_reason) between 1 and 500 then
        v_late := true;
      else
        raise exception using errcode = '22023', message = 'project_cancelled';
      end if;
    end if;
  end loop;
  if exists (select 1 from private.stock_bill_lines l where l.bill_id = v_bill.id and l.plot_id is not null
    and not exists (select 1 from private.stock_project_plots pl where pl.id = l.plot_id and pl.project_id = l.project_id)) then
    raise exception using errcode = '22023', message = 'invalid_plot';
  end if;

  -- Same supplier and normalised number: one confirmation at a time (ADR 0067).
  perform pg_advisory_xact_lock(hashtextextended('stock.bill.dup:' || v_bill.supplier_id::text || ':' || v_bill.supplier_bill_no_norm, 0));
  select exists (select 1 from private.stock_bills b where b.state = 'confirmed' and b.reversed_at is null and b.id <> v_bill.id
    and b.supplier_id = v_bill.supplier_id and b.supplier_bill_no_norm = v_bill.supplier_bill_no_norm) into v_dup;
  if v_dup and not coalesce(p_acknowledge_duplicate, false) then raise exception using errcode = '22023', message = 'duplicate_supplier_bill'; end if;

  -- Cut-over (contract §9): a bill dated before it excludes the warehouse material and warehouse discount lines. Only the Executive overrides.
  if p_overrides is not null and jsonb_typeof(p_overrides) <> 'array' then raise exception using errcode = '22023', message = 'invalid_override'; end if;
  if coalesce(jsonb_array_length(p_overrides), 0) > 0 then
    if v_actor.role <> 'executive' then raise exception using errcode = '42501', message = 'executive_required'; end if;
    for v_override in select value from jsonb_array_elements(p_overrides) loop
      if jsonb_typeof(v_override) <> 'object' or coalesce(v_override->>'line_id', '') !~* v_uuid
        or not exists (select 1 from private.stock_bill_lines l where l.id = (v_override->>'line_id')::uuid and l.bill_id = v_bill.id
          and v_bill.bill_date < v_settings.cutover_date and l.kind in ('material', 'discount') and l.project_id is null) then
        raise exception using errcode = '22023', message = 'invalid_override';
      end if;
      v_over_reason := btrim(v_override->>'reason');
      if v_over_reason is null or length(v_over_reason) not between 1 and 500 then raise exception using errcode = '22023', message = 'invalid_reason'; end if;
    end loop;
  end if;

  perform private.stock_bill_price(v_bill.id, v_bill.vat_mode, v_settings.vat_rate_bp, v_bill.invoice_vat_cents, true);
  v_number := private.sales_number('BAAN_KUNAPAP', 'PB');

  for v_line in select * from private.stock_bill_lines where bill_id = v_bill.id order by line_no loop
    v_candidate := v_bill.bill_date < v_settings.cutover_date and v_line.kind in ('material', 'discount') and v_line.project_id is null;
    v_over_reason := null;
    if v_candidate then
      select btrim(o->>'reason') into v_over_reason from jsonb_array_elements(coalesce(p_overrides, '[]'::jsonb)) o where o->>'line_id' = v_line.id::text limit 1;
    end if;
    v_excluded := v_candidate and v_over_reason is null;
    update private.stock_bill_lines set posting = case when v_excluded then 'excluded_pre_cutover' else 'posted' end,
      exclusion_override_reason = v_over_reason
    where id = v_line.id;
    if v_excluded then continue; end if;

    if v_line.kind = 'material' then
      insert into private.stock_lots (product_id, source, bill_line_id, quantity, pre_vat_cents, vat_cents, open_qty, open_pre_vat_cents, open_vat_cents, fifo_at)
      values (v_line.product_id, 'bill', v_line.id, v_line.quantity, v_line.pre_vat_cents, v_line.vat_cents, v_line.quantity, v_line.pre_vat_cents, v_line.vat_cents, now())
      returning id into v_lot_id;
      v_lots := v_lots + 1;
      if v_line.project_id is not null then
        select id into v_slip_id from private.stock_slips where bill_id = v_bill.id and project_id = v_line.project_id;
        if v_slip_id is null then
          insert into private.stock_slips (number, project_id, source, bill_id, created_by)
          values (private.sales_number('BAAN_KUNAPAP', 'RQ'), v_line.project_id, 'bill', v_bill.id, v_actor.id) returning id into v_slip_id;
          v_slips := v_slips + 1;
        end if;
        insert into private.stock_slip_lines (slip_id, line_no, product_id, lot_id, plot_id, quantity, pre_vat_cents, vat_cents, bill_line_id)
        values (v_slip_id, (select coalesce(max(line_no), 0) + 1 from private.stock_slip_lines where slip_id = v_slip_id), v_line.product_id, v_lot_id,
          v_line.plot_id, v_line.quantity, v_line.pre_vat_cents, v_line.vat_cents, v_line.id) returning id into v_slip_line_id;
        update private.stock_lots set open_qty = 0, open_pre_vat_cents = 0, open_vat_cents = 0 where id = v_lot_id;
        insert into private.stock_cost_rows (project_id, plot_id, kind, pre_vat_cents, vat_cents, bill_id, bill_line_id, slip_line_id, product_id)
        values (v_line.project_id, v_line.plot_id, 'material_stock', v_line.pre_vat_cents, v_line.vat_cents, v_bill.id, v_line.id, v_slip_line_id, v_line.product_id);
      end if;
    else
      insert into private.stock_cost_rows (project_id, plot_id, kind, pre_vat_cents, vat_cents, bill_id, bill_line_id, expense_category_id)
      values (v_line.project_id, v_line.plot_id, 'expense', v_line.pre_vat_cents, v_line.vat_cents, v_bill.id, v_line.id, v_line.expense_category_id);
    end if;
  end loop;

  update private.stock_bills set state = 'confirmed', number = v_number, confirmed_by = v_actor.id, confirmed_at = now(),
    vat_rate_bp = v_settings.vat_rate_bp, duplicate_acknowledged = v_dup,
    late_post_reason = case when v_late then v_reason else null end, version = version + 1
  where id = v_bill.id returning * into v_bill;

  select coalesce(sum(pre_vat_cents), 0), coalesce(sum(vat_cents), 0) into v_pre, v_vat from private.stock_bill_lines where bill_id = v_bill.id;
  insert into private.sales_events (actor_id, action, detail) values (v_actor.id, 'stock.bill.confirm',
    jsonb_build_object('entity', 'bill', 'entity_id', v_bill.id, 'number', v_number, 'supplier_id', v_bill.supplier_id,
      'supplier_bill_no', v_bill.supplier_bill_no, 'pre_vat_total', v_pre::text, 'vat_total', v_vat::text, 'lots', v_lots, 'slips', v_slips,
      'duplicate_acknowledged', v_dup, 'late_post_reason', v_bill.late_post_reason));
  return private.sales_remember('stock.bill.confirm', p_request_id, v_payload, jsonb_build_object('id', v_bill.id, 'number', v_number));
end $$;

-- Same body as 20261206160000 plus payment rows (doc_kind payment, no number) and paid amounts net of withholding.
create or replace function private.stock_project_cost(p_project_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.staff := private.stock_actor();
  v_result jsonb;
begin
  if not private.sales_allowed('stock.cost_view') then raise exception using errcode = '42501', message = 'sales_permission_denied'; end if;
  if not exists (select 1 from public.projects where id = p_project_id) then raise exception using errcode = '42501', message = 'project_unavailable'; end if;

  -- r: every cost row of the Project, classified. Reversal rows stay in, so a reversed document nets to 0 in the sums.
  -- live: r without reversed documents (the negating row and the row it cancels), for the row list.
  with r as materialized (
    select c.id, c.created_at, c.plot_id, c.pre_vat_cents, c.vat_cents, c.reverses_id, c.product_id, c.expense_category_id,
           c.slip_line_id, coalesce(c.bill_id, bl.bill_id) as bill_id, c.payment_id,
           -- 0 once reversed: the two ledger rows already net to 0.
           case when pp.reversed_at is null then coalesce(pp.withheld_cents, 0) else 0 end as withheld_cents,
           case when pp.reversed_at is null and not pp.is_paid then pp.net_cents else 0 end as unpaid_cents,
           case when c.kind = 'material_stock' then 'material' when bl.kind = 'discount' then 'discount' else 'expense' end as category
      from private.stock_cost_rows c left join private.stock_bill_lines bl on bl.id = c.bill_line_id
      left join private.project_payments pp on pp.id = c.payment_id
     where c.project_id = p_project_id),
  live as (
    select x.* from r x where x.reverses_id is null and not exists (select 1 from r y where y.reverses_id = x.id)),
  top as (
    select x.id, x.created_at, x.category, x.plot_id, pl.name as plot_name, x.pre_vat_cents, x.vat_cents,
           -- An auto slip is shown as its bill: the user knows the bill, not the slip.
           case when x.payment_id is not null then 'payment' when s.source = 'issue' then 'issue' else 'bill' end as doc_kind,
           case when x.payment_id is not null then x.payment_id when s.source = 'issue' then s.id else b.id end as doc_id,
           case when s.source = 'issue' then s.number else b.number end as doc_number,
           case x.category when 'material' then p.name when 'discount' then 'ส่วนลด' else ec.label end as label
      from live x
      left join private.stock_slip_lines sl on sl.id = x.slip_line_id
      left join private.stock_slips s on s.id = sl.slip_id
      left join private.stock_bills b on b.id = coalesce(x.bill_id, s.bill_id)
      left join private.stock_products p on p.id = x.product_id
      left join private.stock_expense_categories ec on ec.id = x.expense_category_id
      left join private.stock_project_plots pl on pl.id = x.plot_id
     order by x.created_at desc, x.id desc
     limit 200)  -- shortcut: latest 200 rows; add paging if a Project outgrows it
  select jsonb_build_object(
    'totals', (select jsonb_build_object(
        'material_cents', coalesce(sum(pre_vat_cents) filter (where category = 'material'), 0)::text,
        'expense_cents', coalesce(sum(pre_vat_cents) filter (where category = 'expense'), 0)::text,
        'discount_cents', coalesce(sum(pre_vat_cents) filter (where category = 'discount'), 0)::text,
        'pre_vat_cents', coalesce(sum(pre_vat_cents), 0)::text,
        'vat_cents', coalesce(sum(vat_cents), 0)::text,
        'paid_cents', coalesce(sum(pre_vat_cents + vat_cents - withheld_cents - unpaid_cents), 0)::text,
        'unpaid_cents', coalesce(sum(unpaid_cents), 0)::text) from r),
    'plots', coalesce((select jsonb_agg(jsonb_build_object('plot_id', g.plot_id, 'plot_name', g.plot_name,
        'material_cents', g.material::text, 'expense_cents', g.expense::text, 'discount_cents', g.discount::text,
        'pre_vat_cents', g.pre::text, 'vat_cents', g.vat::text, 'paid_cents', g.paid::text, 'unpaid_cents', g.unpaid::text) order by g.plot_name nulls last, g.plot_id)
      from (select x.plot_id, pl.name as plot_name,
                   coalesce(sum(x.pre_vat_cents) filter (where x.category = 'material'), 0) as material,
                   coalesce(sum(x.pre_vat_cents) filter (where x.category = 'expense'), 0) as expense,
                   coalesce(sum(x.pre_vat_cents) filter (where x.category = 'discount'), 0) as discount,
                   sum(x.pre_vat_cents) as pre, sum(x.vat_cents) as vat,
                   sum(x.pre_vat_cents + x.vat_cents - x.withheld_cents - x.unpaid_cents) as paid, sum(x.unpaid_cents) as unpaid
              from r x left join private.stock_project_plots pl on pl.id = x.plot_id
             group by x.plot_id, pl.name) g), '[]'::jsonb),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'created_at', t.created_at,
        'doc_kind', t.doc_kind, 'doc_id', t.doc_id, 'doc_number', t.doc_number, 'category', t.category,
        'label', t.label, 'plot_id', t.plot_id, 'plot_name', t.plot_name,
        'pre_vat_cents', t.pre_vat_cents::text, 'vat_cents', t.vat_cents::text) order by t.created_at desc, t.id desc) from top t), '[]'::jsonb),
    'row_count', (select count(*) from live))
  into v_result;
  return v_result;
end $$;

create function public.stock_save_expense_category(p_id uuid, p_label text, p_is_active boolean, p_request_id uuid, p_cost_group text default null, p_account_code text default null)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.stock_save_expense_category(p_id, p_label, p_is_active, p_request_id, p_cost_group, p_account_code) $$;
create function public.stock_add_expense_sub_type(p_label text, p_cost_group text, p_account_code text, p_request_id uuid)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.stock_add_expense_sub_type(p_label, p_cost_group, p_account_code, p_request_id) $$;
create function public.stock_set_project_cost_info(p_project_id uuid, p_version bigint, p_cost_kind text, p_cost_company text, p_request_id uuid)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.stock_set_project_cost_info(p_project_id, p_version, p_cost_kind, p_cost_company, p_request_id) $$;
create function public.stock_record_project_payment(p_project_id uuid, p_plot_id uuid, p_expense_category_id uuid, p_payee text, p_detail text,
  p_claimed_on date, p_paid_on date, p_net_cents text, p_withheld_cents text, p_tax_bill_company text, p_acknowledge_duplicate boolean,
  p_request_id uuid, p_is_paid boolean default true)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.stock_record_project_payment(p_project_id, p_plot_id, p_expense_category_id, p_payee, p_detail, p_claimed_on, p_paid_on, p_net_cents, p_withheld_cents, p_tax_bill_company, p_acknowledge_duplicate, p_request_id, p_is_paid) $$;
create function public.stock_settle_project_payment(p_payment_id uuid, p_paid_on date, p_request_id uuid)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.stock_settle_project_payment(p_payment_id, p_paid_on, p_request_id) $$;
create function public.stock_reverse_project_payment(p_payment_id uuid, p_reason text, p_request_id uuid)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.stock_reverse_project_payment(p_payment_id, p_reason, p_request_id) $$;
create function public.stock_cost_projects()
returns jsonb language sql security invoker set search_path = '' as $$
  select private.stock_cost_projects() $$;
create function public.stock_cost_list(p_project_id uuid default null, p_company text default null, p_kind text default null,
  p_group text default null, p_category_id uuid default null, p_payee text default null, p_search text default null,
  p_from date default null, p_to date default null, p_unpaid_only boolean default false, p_limit integer default 50, p_offset integer default 0)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.stock_cost_list(p_project_id, p_company, p_kind, p_group, p_category_id, p_payee, p_search, p_from, p_to, p_unpaid_only, p_limit, p_offset) $$;
create function public.stock_payment_choices()
returns jsonb language sql security invoker set search_path = '' as $$
  select private.stock_payment_choices() $$;
create function public.stock_project_payment(p_payment_id uuid)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.stock_project_payment(p_payment_id) $$;
revoke all on function
  private.stock_save_expense_category(uuid, text, boolean, uuid, text, text), public.stock_save_expense_category(uuid, text, boolean, uuid, text, text),
  private.stock_add_expense_sub_type(text, text, text, uuid), public.stock_add_expense_sub_type(text, text, text, uuid),
  private.stock_set_project_cost_info(uuid, bigint, text, text, uuid), public.stock_set_project_cost_info(uuid, bigint, text, text, uuid),
  private.stock_record_project_payment(uuid, uuid, uuid, text, text, date, date, text, text, text, boolean, uuid, boolean), public.stock_record_project_payment(uuid, uuid, uuid, text, text, date, date, text, text, text, boolean, uuid, boolean),
  private.stock_settle_project_payment(uuid, date, uuid), public.stock_settle_project_payment(uuid, date, uuid),
  private.stock_reverse_project_payment(uuid, text, uuid), public.stock_reverse_project_payment(uuid, text, uuid),
  private.stock_cost_projects(), public.stock_cost_projects(),
  private.stock_payment_choices(), public.stock_payment_choices(),
  private.stock_project_payment(uuid), public.stock_project_payment(uuid),
  private.stock_cost_list(uuid, text, text, text, uuid, text, text, date, date, boolean, integer, integer), public.stock_cost_list(uuid, text, text, text, uuid, text, text, date, date, boolean, integer, integer)
  from public, anon, authenticated;
grant execute on function
  private.stock_save_expense_category(uuid, text, boolean, uuid, text, text), public.stock_save_expense_category(uuid, text, boolean, uuid, text, text),
  private.stock_add_expense_sub_type(text, text, text, uuid), public.stock_add_expense_sub_type(text, text, text, uuid),
  private.stock_set_project_cost_info(uuid, bigint, text, text, uuid), public.stock_set_project_cost_info(uuid, bigint, text, text, uuid),
  private.stock_record_project_payment(uuid, uuid, uuid, text, text, date, date, text, text, text, boolean, uuid, boolean), public.stock_record_project_payment(uuid, uuid, uuid, text, text, date, date, text, text, text, boolean, uuid, boolean),
  private.stock_settle_project_payment(uuid, date, uuid), public.stock_settle_project_payment(uuid, date, uuid),
  private.stock_reverse_project_payment(uuid, text, uuid), public.stock_reverse_project_payment(uuid, text, uuid),
  private.stock_cost_projects(), public.stock_cost_projects(),
  private.stock_payment_choices(), public.stock_payment_choices(),
  private.stock_project_payment(uuid), public.stock_project_payment(uuid),
  private.stock_cost_list(uuid, text, text, text, uuid, text, text, date, date, boolean, integer, integer), public.stock_cost_list(uuid, text, text, text, uuid, text, text, date, date, boolean, integer, integer)
  to authenticated;

commit;
