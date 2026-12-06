import "server-only";
import { z } from "zod";
import type { requireStockStaff } from "@/lib/supabase/staff";

type Supabase = Awaited<ReturnType<typeof requireStockStaff>>["supabase"];
// stock_work_queue (ADR 0072): warehouse Lots from bills confirmed over 14 days ago, Executive only. No cost figures.
const queueSchema = z.object({
  total_bills: z.number().int(),
  bills: z.object({
    id: z.uuid(), number: z.string(), confirmed_at: z.string(), confirmed_by_name: z.string().nullable(), supplier_name: z.string().nullable(), days: z.number().int(),
    lines: z.object({ product_id: z.uuid(), product_name: z.string(), unit: z.string(), open_qty: z.number(), qty_decimals: z.number().int() }).array(),
  }).array(),
});
export type StockQueue = z.infer<typeof queueSchema>;
export type StockQueueBill = StockQueue["bills"][number];

export const queueQty = (line: StockQueueBill["lines"][number]) => `${line.open_qty.toFixed(line.qty_decimals)} ${line.unit}`;

/** `null` when the caller may not see it or the load fails: the page then shows nothing for this section instead of breaking. */
export async function stockWorkQueue(supabase: Supabase): Promise<StockQueue | null> {
  const { data, error } = await supabase.rpc("stock_work_queue");
  const parsed = error ? null : queueSchema.safeParse(data);
  return parsed?.success ? parsed.data : null;
}
