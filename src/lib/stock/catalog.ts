import "server-only";
import { z } from "zod";
import type { requireStockStaff } from "@/lib/supabase/staff";

// stock_catalog: master data only, every row with is_active so the screen can reactivate. No cost field exists on these tables.
const labelled = z.object({ id: z.uuid(), label: z.string(), is_active: z.boolean() });
const catalogSchema = z.object({
  units: labelled.array(),
  expense_categories: labelled.array(),
  products: z.object({
    id: z.uuid(), name: z.string(), unit_id: z.uuid(), qty_decimals: z.number().int().min(0).max(3), is_active: z.boolean(),
    version: z.number().int().positive(),
  }).array(),
  suppliers: z.object({
    id: z.uuid(), name: z.string(), tax_id: z.string().nullable(), contact: z.string().nullable(), phone: z.string().nullable(),
    address: z.string().nullable(), is_active: z.boolean(), version: z.number().int().positive(),
  }).array(),
});
export type StockCatalog = z.infer<typeof catalogSchema>;
export type StockProduct = StockCatalog["products"][number];
export type StockSupplier = StockCatalog["suppliers"][number];
export type StockLabelled = z.infer<typeof labelled>;

/** `null` when the caller lacks Stock access, so the page can explain instead of showing an error. */
export async function stockCatalog(supabase: Awaited<ReturnType<typeof requireStockStaff>>["supabase"]): Promise<StockCatalog | null> {
  const { data, error } = await supabase.rpc("stock_catalog");
  if (error?.code === "42501") return null;
  const parsed = error ? null : catalogSchema.safeParse(data);
  if (!parsed?.success) throw new Error("โหลดข้อมูลหลักสต็อกไม่ได้ กรุณาลองใหม่");
  return parsed.data;
}

/** Case-insensitive substring match on any of the fields, for the catalog search box. */
export const matchesSearch = (search: string, ...fields: (string | null)[]) => {
  const needle = search.trim().toLowerCase();
  return !needle || fields.some(field => field?.toLowerCase().includes(needle));
};
