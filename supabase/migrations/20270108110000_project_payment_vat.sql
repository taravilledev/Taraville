-- A project payment can carry VAT, typed from the document (ADR 0094, amendment 2026-12-24).
-- net_cents stays what the payee gets, now VAT included: ledger pre-VAT = net + withheld - vat. Older payments have VAT 0.
alter table private.project_payments
  add column vat_cents bigint not null default 0 check (vat_cents >= 0),
  add constraint project_payments_vat_below_total check (vat_cents < net_cents + withheld_cents);

-- DROP first: a new parameter would make a second overload. It has a default, so the v0.20.0 form keeps saving.
drop function public.stock_record_project_payment(uuid, uuid, uuid, text, text, date, date, text, text, text, boolean, uuid, boolean);
drop function private.stock_record_project_payment(uuid, uuid, uuid, text, text, date, date, text, text, text, boolean, uuid, boolean);
-- Same body as 20270107100000 plus p_vat_cents.
create function private.stock_record_project_payment(p_project_id uuid, p_plot_id uuid, p_expense_category_id uuid, p_payee text, p_detail text,
  p_claimed_on date, p_paid_on date, p_net_cents text, p_withheld_cents text, p_tax_bill_company text, p_acknowledge_duplicate boolean,
  p_request_id uuid, p_is_paid boolean default true, p_vat_cents text default '0')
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
  v_vat bigint;
  v_company private.company_code;
  v_payload jsonb := jsonb_build_object('project', p_project_id, 'plot', p_plot_id, 'category', p_expense_category_id, 'payee', p_payee,
    'detail', p_detail, 'claimed_on', p_claimed_on, 'paid_on', p_paid_on, 'net', p_net_cents, 'withheld', p_withheld_cents, 'vat', p_vat_cents,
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
    or coalesce(p_net_cents, '') !~ '^[1-9][0-9]{0,13}$' or coalesce(p_withheld_cents, '0') !~ '^(0|[1-9][0-9]{0,13})$'
    or coalesce(p_vat_cents, '0') !~ '^(0|[1-9][0-9]{0,13})$' then
    raise exception using errcode = '22023', message = 'invalid_payment';
  end if;
  v_net := p_net_cents::bigint;
  v_withheld := coalesce(p_withheld_cents, '0')::bigint;
  v_vat := coalesce(p_vat_cents, '0')::bigint;
  if v_vat >= v_net + v_withheld then raise exception using errcode = '22023', message = 'invalid_payment'; end if;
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

  insert into private.project_payments (project_id, plot_id, expense_category_id, payee, detail, claimed_on, is_paid, paid_on, net_cents, withheld_cents, vat_cents,
    tax_bill_company, created_by, request_id)
  values (p_project_id, p_plot_id, p_expense_category_id, v_payee, v_detail, p_claimed_on, p_is_paid, p_paid_on, v_net, v_withheld, v_vat,
    v_company, v_actor.id, p_request_id)
  returning id into v_id;
  -- The ledger holds the amount before withholding: the company also pays the withheld part.
  -- A waiting payment posts too: the work is done, so it is a cost of the Project from now on.
  insert into private.stock_cost_rows (project_id, plot_id, kind, pre_vat_cents, vat_cents, expense_category_id, payment_id)
  values (p_project_id, p_plot_id, 'expense', v_net + v_withheld - v_vat, v_vat, p_expense_category_id, v_id);
  insert into private.sales_events (actor_id, action, detail) values (v_actor.id, 'stock.project_payment.record',
    jsonb_build_object('entity', 'project_payment', 'entity_id', v_id, 'project_id', p_project_id, 'net_cents', v_net::text,
      'withheld_cents', v_withheld::text, 'vat_cents', v_vat::text, 'is_paid', p_is_paid, 'duplicate_acknowledged', coalesce(p_acknowledge_duplicate, false)));
  return private.sales_remember('stock.project_payment.record', p_request_id, v_payload, jsonb_build_object('id', v_id));
end $$;

create function public.stock_record_project_payment(p_project_id uuid, p_plot_id uuid, p_expense_category_id uuid, p_payee text, p_detail text,
  p_claimed_on date, p_paid_on date, p_net_cents text, p_withheld_cents text, p_tax_bill_company text, p_acknowledge_duplicate boolean,
  p_request_id uuid, p_is_paid boolean default true, p_vat_cents text default '0')
returns jsonb language sql security invoker set search_path = '' as $$
  select private.stock_record_project_payment(p_project_id, p_plot_id, p_expense_category_id, p_payee, p_detail, p_claimed_on, p_paid_on, p_net_cents, p_withheld_cents, p_tax_bill_company, p_acknowledge_duplicate, p_request_id, p_is_paid, p_vat_cents) $$;

revoke all on function private.stock_record_project_payment(uuid, uuid, uuid, text, text, date, date, text, text, text, boolean, uuid, boolean, text), public.stock_record_project_payment(uuid, uuid, uuid, text, text, date, date, text, text, text, boolean, uuid, boolean, text)
  from public, anon, authenticated;
grant execute on function private.stock_record_project_payment(uuid, uuid, uuid, text, text, date, date, text, text, text, boolean, uuid, boolean, text), public.stock_record_project_payment(uuid, uuid, uuid, text, text, date, date, text, text, text, boolean, uuid, boolean, text)
  to authenticated;

-- Same body as 20270107100000 plus vat_cents.
create or replace function private.stock_project_payment(p_payment_id uuid)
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
      'settled_at', x.settled_at, 'settled_by_name', d.full_name, 'net_cents', x.net_cents::text, 'withheld_cents', x.withheld_cents::text, 'vat_cents', x.vat_cents::text,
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
