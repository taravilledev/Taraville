import "server-only";
import { z } from "zod";
import type { requireStockStaff } from "@/lib/supabase/staff";
import { COMPANY_CODES, COST_GROUPS, COST_KINDS, costPeriod, type CostFilters } from "@/lib/stock/cost-view";

// Readers of the construction cost pages (ADR 0094). Every RPC needs stock.cost_view; satang arrive as text.
type Supabase = Awaited<ReturnType<typeof requireStockStaff>>["supabase"];
const money = z.string().regex(/^-?\d+$/);
const count = z.number().int().nonnegative();
const group = z.enum(COST_GROUPS);
const project = { cost_kind: z.enum(COST_KINDS).nullable(), cost_company: z.enum(COMPANY_CODES).nullable() };

// amount = what the payee gets, paid or still waiting; unpaid = the waiting part of it.
const split = { amount_cents: money, unpaid_cents: money, count, unpaid_count: count };
const groupTotal = z.object({ ...split, withheld_cents: money, gross_cents: money });
const rowSchema = z.object({
  id: z.uuid(), source: z.enum(["payment", "bill", "issue"]), doc_id: z.uuid(), doc_number: z.string().nullable(),
  project_id: z.uuid(), project_code: z.string(), site_name: z.string().nullable(), ...project,
  cost_date: z.string(), is_paid: z.boolean(), paid_on: z.string().nullable(), plot_name: z.string().nullable(), cost_group: group,
  category_label: z.string().nullable(), account_code: z.string().nullable(), payee: z.string().nullable(), detail: z.string().nullable(),
  tax_bill_company: z.enum(COMPANY_CODES).nullable(), amount_cents: money, withheld_cents: money, gross_cents: money,
});
export type CostRow = z.infer<typeof rowSchema>;
const listSchema = z.object({
  groups: z.object({ labour: groupTotal, material: groupTotal, other: groupTotal }),
  sub_types: z.object({ expense_category_id: z.uuid(), label: z.string(), account_code: z.string().nullable(), cost_group: group, ...split }).array(),
  months: z.object({ month: z.string(), amount_cents: money, count }).array(),
  payees: z.object({ payee: z.string().nullable(), amount_cents: money, count, last_date: z.string() }).array(),
  row_count: count,
  rows: rowSchema.array(),
});
export type CostList = z.infer<typeof listSchema>;

const PAGE = 1000; // the RPC's own limit

/** Up to `want` rows with the totals of every matching row; with `isAllOrNothing`, a longer list stops after the first page, for a caller that refuses it. `null` when the Project does not exist or the caller lost the grant. */
export async function costList(supabase: Supabase, filters: Omit<CostFilters, "show" | "view">, want: number, isAllOrNothing = false): Promise<CostList | null> {
  const period = costPeriod(filters);
  const read = async (limit: number, offset: number) => {
    const { data, error } = await supabase.rpc("stock_cost_list", {
      p_project_id: filters.project ?? null, p_company: filters.company ?? null, p_kind: filters.kind ?? null, p_group: filters.group ?? null,
      p_category_id: filters.category ?? null, p_payee: filters.payee ?? null, p_search: filters.q ?? null,
      p_from: period?.from ?? null, p_to: period?.to ?? null, p_unpaid_only: filters.status === "unpaid", p_limit: limit, p_offset: offset,
    });
    if (error?.code === "42501") return null;
    const parsed = error ? null : listSchema.safeParse(data);
    if (!parsed?.success) throw new Error("โหลดค่าใช้จ่ายไม่ได้ กรุณาลองใหม่");
    return parsed.data;
  };
  const first = await read(Math.min(want, PAGE), 0);
  if (!first || (isAllOrNothing && first.row_count > want)) return first;
  // One page after another: each call sums the whole ledger, so a long export must not run them all at once.
  const until = Math.min(want, first.row_count);
  for (let offset = PAGE; offset < until; offset += PAGE) {
    const next = await read(Math.min(PAGE, until - offset), offset);
    if (!next) return null;
    first.rows.push(...next.rows);
  }
  return first;
}

const projectSchema = z.object({
  id: z.uuid(), code: z.string(), site_name: z.string().nullable(), location: z.string().nullable(), status: z.enum(["active", "cancelled"]), ...project,
  labour_cents: money, material_cents: money, other_cents: money, total_cents: money, unpaid_cents: money, row_count: count,
  first_date: z.string().nullable(), last_date: z.string().nullable(),
}).array();
export type CostProject = z.infer<typeof projectSchema>[number];

export async function costProjects(supabase: Supabase): Promise<CostProject[]> {
  const { data, error } = await supabase.rpc("stock_cost_projects");
  const parsed = error ? null : projectSchema.safeParse(data);
  if (!parsed?.success) throw new Error("โหลดรายการโครงการไม่ได้ กรุณาลองใหม่");
  return parsed.data;
}

const choicesSchema = z.object({
  sub_types: z.object({ id: z.uuid(), label: z.string(), cost_group: group, account_code: z.string().nullable() }).array(),
  payees: z.string().array(),
});
export type PaymentChoices = z.infer<typeof choicesSchema>;

export async function paymentChoices(supabase: Supabase): Promise<PaymentChoices> {
  const { data, error } = await supabase.rpc("stock_payment_choices");
  const parsed = error ? null : choicesSchema.safeParse(data);
  if (!parsed?.success) throw new Error("โหลดประเภทค่าใช้จ่ายไม่ได้ กรุณาลองใหม่");
  return parsed.data;
}

const paymentSchema = z.object({
  id: z.uuid(), project_id: z.uuid(), project_code: z.string(), site_name: z.string().nullable(), ...project, plot_name: z.string().nullable(),
  cost_group: group, category_label: z.string(), account_code: z.string().nullable(), payee: z.string(), detail: z.string().nullable(),
  claimed_on: z.string(), is_paid: z.boolean(), paid_on: z.string().nullable(), settled_at: z.string().nullable(), settled_by_name: z.string().nullable(), net_cents: money, withheld_cents: money, vat_cents: money, gross_cents: money,
  tax_bill_company: z.enum(COMPANY_CODES).nullable(), created_at: z.string(), created_by_name: z.string().nullable(),
  reversed_at: z.string().nullable(), reversed_by_name: z.string().nullable(), reverse_reason: z.string().nullable(), can_settle: z.boolean(), can_reverse: z.boolean(),
});
const filesSchema = z.object({
  files: z.object({ id: z.uuid(), path: z.string(), mime: z.string(), size_bytes: z.number(), attached_at: z.string(), attached_by_name: z.string().nullable() }).array(),
  can_attach: z.boolean(), can_detach: z.boolean(),
});

/** One recorded payment with its files, reversed or not; `null` when there is no such payment. */
export async function projectPayment(supabase: Supabase, id: string) {
  const [payment, files] = await Promise.all([
    supabase.rpc("stock_project_payment", { p_payment_id: id }), supabase.rpc("stock_payment_files", { p_payment_id: id }),
  ]);
  if (payment.error?.code === "42501" || files.error?.code === "42501") return null;
  const parsed = { payment: paymentSchema.safeParse(payment.data), files: filesSchema.safeParse(files.data) };
  if (!parsed.payment.success || !parsed.files.success) throw new Error("โหลดรายการจ่ายไม่ได้ กรุณาลองใหม่");
  return { ...parsed.payment.data, ...parsed.files.data };
}
