import "server-only";
import { z } from "zod";
import type { requireStockStaff } from "@/lib/supabase/staff";

type Supabase = Awaited<ReturnType<typeof requireStockStaff>>["supabase"];
const money = z.string().regex(/^-?\d+$/);

// stock_on_hand: value fields only with stock.cost_view.
const onHandRow = z.object({
  id: z.uuid(), name: z.string(), unit: z.string(), qty_decimals: z.number().int(), is_active: z.boolean(), qty: z.string(), lots: z.number().int(),
  last_received_at: z.string().nullable(), value_pre_vat_cents: money.optional(),
});
const onHandSchema = z.object({ total_count: z.number().int(), rows: onHandRow.array(), total_value_pre_vat_cents: money.optional() });
export type OnHand = z.infer<typeof onHandSchema>;
export type OnHandRow = z.infer<typeof onHandRow>;

// stock_open_lots: open Lots in the order an issue takes them. unit_cost only with stock.cost_view.
const lotSchema = z.object({
  id: z.uuid(), product_id: z.uuid(), source: z.enum(["opening", "bill"]), doc_number: z.string().nullable(), fifo_at: z.string(),
  quantity: z.string(), open_qty: z.string(), unit_cost_pre_vat_cents: money.optional(),
});
export type OpenLot = z.infer<typeof lotSchema>;

// stock_slip: amounts only with stock.cost_view.
const slipSchema = z.object({
  id: z.uuid(), number: z.string(), source: z.enum(["bill", "issue"]), note: z.string().nullable(),
  project_id: z.uuid(), project_code: z.string(), site_name: z.string().nullable(), bill_id: z.uuid().nullable(), bill_number: z.string().nullable(),
  created_at: z.string(), created_by_name: z.string().nullable(),
  reversed_at: z.string().nullable(), reversed_by_name: z.string().nullable(), reversal_reason: z.string().nullable(), can_reverse: z.boolean(),
  totals: z.object({ pre_vat_cents: money, vat_cents: money }).optional(),
  lines: z.object({
    line_no: z.number().int(), product_name: z.string(), unit_label: z.string(), qty_decimals: z.number().int(), quantity: z.string(),
    lot_doc_number: z.string().nullable(), plot_name: z.string().nullable(), pre_vat_cents: money.optional(), vat_cents: money.optional(),
  }).array(),
});
export type Slip = z.infer<typeof slipSchema>;

/** `null` when the caller lacks Stock access, so the page can explain instead of showing an error. */
export async function stockOnHand(supabase: Supabase, filter: { search?: string; inStock: boolean; page: number; size: number }): Promise<OnHand | null> {
  const { data, error } = await supabase.rpc("stock_on_hand", {
    p_search: filter.search || null, p_in_stock: filter.inStock, p_limit: filter.size, p_offset: (filter.page - 1) * filter.size,
  });
  if (error?.code === "42501") return null;
  const parsed = error ? null : onHandSchema.safeParse(data);
  if (!parsed?.success) throw new Error("โหลดยอดคงเหลือไม่ได้ กรุณาลองใหม่");
  return parsed.data;
}

/** One product's open Lots, or every product's when `productId` is null. `null` when the caller lacks Stock access. */
export async function stockOpenLots(supabase: Supabase, productId: string | null): Promise<OpenLot[] | null> {
  const { data, error } = await supabase.rpc("stock_open_lots", { p_product_id: productId });
  if (error?.code === "42501") return null;
  const parsed = error ? null : lotSchema.array().safeParse(data);
  if (!parsed?.success) throw new Error("โหลดล็อตคงเหลือไม่ได้ กรุณาลองใหม่");
  return parsed.data;
}

/** `null` when the slip does not exist or the caller lacks Stock access. */
export async function stockSlip(supabase: Supabase, id: string): Promise<Slip | null> {
  const { data, error } = await supabase.rpc("stock_slip", { p_id: id });
  if (error?.code === "42501") return null;
  const parsed = error ? null : slipSchema.safeParse(data);
  if (!parsed?.success) throw new Error("โหลดใบเบิกไม่ได้ กรุณาลองใหม่");
  return parsed.data;
}
