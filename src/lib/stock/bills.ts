import "server-only";
import { z } from "zod";
import type { requireStockStaff } from "@/lib/supabase/staff";

type Supabase = Awaited<ReturnType<typeof requireStockStaff>>["supabase"];
const money = z.string().regex(/^-?\d+$/);
const vatMode = z.enum(["none", "included", "added"]);

// stock_bills: amounts (total_cents) only with stock.cost_view.
const listBill = z.object({
  id: z.uuid(), number: z.string().nullable(), state: z.enum(["draft", "confirmed", "reversed"]), bill_date: z.string().nullable(),
  supplier_id: z.uuid().nullable(), supplier_name: z.string().nullable(), supplier_bill_no: z.string().nullable(),
  warehouse_line_count: z.number().int(), project_codes: z.string().array(), vat_mode: vatMode.nullable(),
  duplicate_acknowledged: z.boolean(), created_by_name: z.string().nullable(), reversed_at: z.string().nullable(), total_cents: money.optional(),
});
const listSchema = z.object({ opening_confirmed: z.boolean().nullable(), bills: listBill.array() });
export type BillListItem = z.infer<typeof listBill>;

const line = z.object({
  id: z.uuid(), line_no: z.number().int(), kind: z.enum(["material", "expense", "discount"]),
  product_id: z.uuid().nullable(), product_name: z.string().nullable(), unit_label: z.string().nullable(), qty_decimals: z.number().int().nullable(),
  expense_category_id: z.uuid().nullable(), expense_category_label: z.string().nullable(), quantity: z.string().nullable(),
  project_id: z.uuid().nullable(), project_code: z.string().nullable(), project_name: z.string().nullable(),
  plot_id: z.uuid().nullable(), plot_name: z.string().nullable(),
  posting: z.enum(["posted", "excluded_pre_cutover"]).nullable(), exclusion_override_reason: z.string().nullable(),
  unit_price_centi: money.nullable().optional(), discount_cents: money.nullable().optional(),
  line_cents: money.optional(), pre_vat_cents: money.optional(), vat_cents: money.optional(),
});
const amounts = z.object({ pre_vat_cents: money, vat_cents: money }).partial();
const effects = z.object({
  lots: z.object({ id: z.uuid(), line_no: z.number().int(), product_name: z.string(), unit_label: z.string(), qty_decimals: z.number().int(),
    quantity: z.string(), project_code: z.string().nullable() }).and(amounts).array(),
  slips: z.object({ id: z.uuid(), number: z.string(), project_id: z.uuid(), project_code: z.string(),
    lines: z.object({ product_name: z.string(), unit_label: z.string(), qty_decimals: z.number().int(), quantity: z.string() }).and(amounts).array() }).array(),
  costs: z.object({ project_id: z.uuid().nullable(), project_code: z.string().nullable(), pre_vat_cents: money, vat_cents: money }).array(),
});
// stock_bill: only with stock.cost_view (otherwise an empty list and both flags false).
const billFile = z.object({ id: z.uuid(), path: z.string(), mime: z.string(), size_bytes: z.number().int().nonnegative(),
  attached_at: z.string(), attached_by_name: z.string().nullable() });
export type BillFile = z.infer<typeof billFile>;
const billSchema = z.object({
  id: z.uuid(), number: z.string().nullable(), version: z.number().int().positive(), state: z.enum(["draft", "confirmed", "reversed"]),
  bill_date: z.string().nullable(), supplier_id: z.uuid().nullable(), supplier_name: z.string().nullable(), supplier_bill_no: z.string().nullable(),
  vat_mode: vatMode.nullable(), vat_rate_bp: z.number().int(), duplicate_acknowledged: z.boolean(), late_post_reason: z.string().nullable(),
  created_by_name: z.string().nullable(), created_at: z.string(), confirmed_by_name: z.string().nullable(), confirmed_at: z.string().nullable(),
  cutover_date: z.string().nullable(), invoice_vat_cents: money.optional(),
  reversed_at: z.string().nullable(), reversed_by_name: z.string().nullable(), reversal_reason: z.string().nullable(), can_reverse: z.boolean(),
  lines: line.array(),
  totals: z.object({ pre_vat_cents: money, vat_cents: money, computed_vat_cents: money, invoice_vat_cents: money, difference_cents: money, total_cents: money }).nullable(),
  effects: effects.nullable(),
  files: billFile.array(), can_attach: z.boolean(), can_detach: z.boolean(),
});
export type Bill = z.infer<typeof billSchema>;
export type BillLine = z.infer<typeof line>;

const duplicates = z.object({ id: z.uuid(), number: z.string(), bill_date: z.string(), total_cents: money.nullable() }).array();
const vatDefault = z.object({ vat_mode: vatMode, number: z.string(), bill_date: z.string() }).nullable();
export type VatDefault = z.infer<typeof vatDefault>;
export type DuplicateBill = z.infer<typeof duplicates>[number];

/** `null` when the caller lacks Stock access, so the page can explain instead of showing an error. */
export async function stockBills(supabase: Supabase, filter: { month?: string | null; search?: string; supplierId?: string | null } = {}) {
  const { data, error } = await supabase.rpc("stock_bills", { p_month: filter.month || null, p_search: filter.search || null, p_supplier_id: filter.supplierId || null });
  if (error?.code === "42501") return null;
  const parsed = error ? null : listSchema.safeParse(data);
  if (!parsed?.success) throw new Error("โหลดรายการบิลซื้อไม่ได้ กรุณาลองใหม่");
  return parsed.data;
}

/** `null` when the bill does not exist or the caller lacks Stock access. */
export async function stockBill(supabase: Supabase, id: string): Promise<Bill | null> {
  const { data, error } = await supabase.rpc("stock_bill", { p_id: id });
  if (error?.code === "42501") return null;
  const parsed = error ? null : billSchema.safeParse(data);
  if (!parsed?.success) throw new Error("โหลดบิลซื้อไม่ได้ กรุณาลองใหม่");
  return parsed.data;
}

export async function supplierVatDefault(supabase: Supabase, supplierId: string): Promise<VatDefault> {
  const { data, error } = await supabase.rpc("stock_supplier_vat_default", { p_supplier_id: supplierId });
  const parsed = error ? null : vatDefault.safeParse(data);
  return parsed?.success ? parsed.data : null;
}

export async function checkDuplicate(supabase: Supabase, supplierId: string, billNo: string): Promise<DuplicateBill[]> {
  const { data, error } = await supabase.rpc("stock_check_duplicate", { p_supplier_id: supplierId, p_supplier_bill_no: billNo });
  const parsed = error ? null : duplicates.safeParse(data);
  return parsed?.success ? parsed.data : [];
}
