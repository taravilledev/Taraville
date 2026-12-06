import "server-only";
import { z } from "zod";
import type { requireStockStaff } from "@/lib/supabase/staff";

// stock_opening_state: Executive only. Amounts are satang digit strings and quantities text, as the RPC sends them.
const line = z.object({
  product_id: z.uuid(), product_name: z.string(), unit_label: z.string(), qty_decimals: z.number().int().min(0).max(3),
  quantity: z.string(), pre_vat_cents: z.string().nullable(), vat_cents: z.string(),
});
const count = z.object({
  id: z.uuid(), number: z.string().nullable(), version: z.number().int().positive(), confirmed_at: z.string().nullable(),
  confirmed_by_name: z.string().nullable(), reversed_at: z.string().nullable(), reversed_by_name: z.string().nullable(), reversal_reason: z.string().nullable(),
  can_reverse: z.boolean(), lines: line.array(), line_count: z.number().int(), pre_vat_total: z.string(), vat_total: z.string(),
});
const stateSchema = z.object({
  settings: z.object({
    cutover_date: z.string().nullable(), vat_rate_bp: z.number().int(), opening_confirmed_at: z.string().nullable(),
    cutover_locked_at: z.string().nullable(), version: z.number().int().positive(),
  }),
  confirmed: count.nullable(),
  draft: count.nullable(),
  last_reversed: count.nullable(),
});
export type OpeningState = z.infer<typeof stateSchema>;
export type OpeningCount = z.infer<typeof count>;
export type OpeningLine = z.infer<typeof line>;

/** `null` when the caller is not an Executive, so the page can explain instead of showing an error. */
export async function openingState(supabase: Awaited<ReturnType<typeof requireStockStaff>>["supabase"]): Promise<OpeningState | null> {
  const { data, error } = await supabase.rpc("stock_opening_state");
  if (error?.code === "42501") return null;
  const parsed = error ? null : stateSchema.safeParse(data);
  if (!parsed?.success) throw new Error("โหลดยอดยกมาและการตั้งค่าสต็อกไม่ได้ กรุณาลองใหม่");
  return parsed.data;
}
