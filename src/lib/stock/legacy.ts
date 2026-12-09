import "server-only";
import { z } from "zod";
import type { requireStockStaff } from "@/lib/supabase/staff";
import type { LegacyParams } from "./legacy-params";

// stock_legacy_items: one page of the legacy picker. last_price_centi / total_cents arrive only for callers holding stock.cost_view.
const decision = z.enum(["imported", "skipped"]).nullable();
const row = z.object({
  id: z.uuid(), legacy_id: z.string(), name: z.string(), business: z.string().nullable(), unit_label: z.string().nullable(),
  times_bought: z.number().int(), last_bought: z.string().nullable(), dup_group: z.string().nullable(), group_size: z.number().int(),
  group_imported_id: z.uuid().nullable(), decision, decided_at: z.string().nullable(), decided_by_name: z.string().nullable(), catalog_id: z.uuid().nullable(),
  group_members: z.object({
    id: z.uuid(), name: z.string(), unit_label: z.string().nullable(), times_bought: z.number().int(), last_bought: z.string().nullable(), decision,
  }).array(),
  tax_id: z.string().nullable().optional(), contact: z.string().nullable().optional(), phone: z.string().nullable().optional(),
  address: z.string().nullable().optional(), last_supplier: z.string().nullable().optional(), legacy_balance: z.string().nullable().optional(),
  last_price_centi: z.string().nullable().optional(), total_cents: z.string().nullable().optional(),
});
const pageSchema = z.object({
  total_count: z.number().int(), counts: z.object({ undecided: z.number().int(), imported: z.number().int(), skipped: z.number().int(), left: z.number().int() }), rows: row.array(),
});
export type LegacyPage = z.infer<typeof pageSchema>;
export type LegacyRow = LegacyPage["rows"][number];
export const LEGACY_PAGE_SIZE = 50;

/** `null` when the caller lacks the grant for this kind, so the page can explain instead of showing an error. */
export async function stockLegacyItems(supabase: Awaited<ReturnType<typeof requireStockStaff>>["supabase"], params: LegacyParams): Promise<LegacyPage | null> {
  const { data, error } = await supabase.rpc("stock_legacy_items", {
    p_kind: params.kind, p_search: params.search || null, p_status: params.status, p_sort: params.sort,
    p_limit: LEGACY_PAGE_SIZE, p_offset: (params.page - 1) * LEGACY_PAGE_SIZE, p_left: params.left,
  });
  if (error?.code === "42501") return null;
  const parsed = error ? null : pageSchema.safeParse(data);
  if (!parsed?.success) throw new Error("โหลดรายการจากระบบเก่าไม่ได้ กรุณาลองใหม่");
  return parsed.data;
}
