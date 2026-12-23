import "server-only";
import { z } from "zod";
import type { requireStockStaff } from "@/lib/supabase/staff";
import { COMPANY_CODES, COST_KINDS } from "@/lib/stock/cost-view";

// stock_project_options: operational identity only. The RPC never returns Lead or customer fields (contract §2.5).
const optionSchema = z.object({
  id: z.uuid(), code: z.string(), site_name: z.string().nullable(), location: z.string().nullable(),
  status: z.enum(["active", "cancelled"]), origin: z.enum(["lead", "stock"]), version: z.number().int().positive(),
  cost_kind: z.enum(COST_KINDS).nullable(), cost_company: z.enum(COMPANY_CODES).nullable(),
  plots: z.array(z.object({ id: z.uuid(), name: z.string(), is_active: z.boolean() })),
});
export type StockProject = z.infer<typeof optionSchema>;

/** `null` when the caller lacks Stock access, so the page can explain instead of showing an error. */
export async function stockProjects(supabase: Awaited<ReturnType<typeof requireStockStaff>>["supabase"],
  options: { search?: string; includeCancelled?: boolean } = {}): Promise<StockProject[] | null> {
  const { data, error } = await supabase.rpc("stock_project_options", {
    p_search: options.search || null, p_include_cancelled: options.includeCancelled ?? false,
  });
  if (error?.code === "42501") return null;
  const parsed = error ? null : optionSchema.array().safeParse(data);
  if (!parsed?.success) throw new Error("โหลดรายการโครงการไม่ได้ กรุณาลองใหม่");
  return parsed.data;
}

/** The picker label of contract §3.6: the site name with the code, or the code alone. Never the customer's name. */
export const projectLabel = (project: Pick<StockProject, "code" | "site_name">) =>
  project.site_name ? `${project.code} · ${project.site_name}` : project.code;
