import { z } from "zod";
import type { requireStockStaff } from "@/lib/supabase/staff";
// stock_access: the caller's own Stock grants, from the same private.sales_allowed the write RPCs check. Hiding UI is extra; the RPCs still refuse.
const accessSchema = z.object({
  view: z.boolean(), cost_view: z.boolean(), receive: z.boolean(), issue: z.boolean(),
  product_maintain: z.boolean(), supplier_maintain: z.boolean(), project_maintain: z.boolean(), is_executive: z.boolean(),
});
export type StockAccess = z.infer<typeof accessSchema>;

/** `null` when the caller is not active staff, so the page can explain instead of showing an error. */
export async function stockAccess(supabase: Pick<Awaited<ReturnType<typeof requireStockStaff>>["supabase"], "rpc">): Promise<StockAccess | null> {
  const { data, error } = await supabase.rpc("stock_access");
  if (error?.code === "42501") return null;
  const parsed = error ? null : accessSchema.safeParse(data);
  if (!parsed?.success) throw new Error("โหลดสิทธิ์งานสต็อกไม่ได้ กรุณาลองใหม่");
  return parsed.data;
}
