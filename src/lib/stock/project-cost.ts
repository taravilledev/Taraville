import "server-only";
import { z } from "zod";
import type { requireStockStaff } from "@/lib/supabase/staff";

type Supabase = Awaited<ReturnType<typeof requireStockStaff>>["supabase"];
const money = z.string().regex(/^-?\d+$/);

// stock_project_cost (ADR 0073): cost is pre-VAT, VAT beside it. Needs stock.cost_view.
const sums = { labour_cents: money, material_cents: money, other_cents: money, discount_cents: money, pre_vat_cents: money, vat_cents: money, paid_cents: money, unpaid_cents: money };
const costSchema = z.object({
  totals: z.object(sums),
  plots: z.object({ plot_id: z.uuid().nullable(), plot_name: z.string().nullable(), ...sums }).array(),
  rows: z.object({
    id: z.uuid(), created_at: z.string(), doc_kind: z.enum(["issue", "bill", "payment"]), doc_id: z.uuid(), doc_number: z.string().nullable(), // a payment has no number
    category: z.enum(["material", "expense", "discount"]), label: z.string().nullable(), plot_id: z.uuid().nullable(), plot_name: z.string().nullable(),
    pre_vat_cents: money, vat_cents: money,
  }).array(),
  row_count: z.number().int(),
});
export type ProjectCost = z.infer<typeof costSchema>;

// stock_project_documents: no amounts, needs stock.view.
const documentsSchema = z.object({
  doc_kind: z.enum(["issue", "bill"]), id: z.uuid(), number: z.string(), date: z.string(), plot_names: z.string().array(), reversed: z.boolean(),
}).array();
export type ProjectDocument = z.infer<typeof documentsSchema>[number];

/** `null` when the caller may not see it or the load fails: the page then leaves the section out instead of breaking. */
export async function stockProjectCost(supabase: Supabase, projectId: string): Promise<ProjectCost | null> {
  const { data, error } = await supabase.rpc("stock_project_cost", { p_project_id: projectId });
  const parsed = error ? null : costSchema.safeParse(data);
  return parsed?.success ? parsed.data : null;
}

export async function stockProjectDocuments(supabase: Supabase, projectId: string): Promise<ProjectDocument[] | null> {
  const { data, error } = await supabase.rpc("stock_project_documents", { p_project_id: projectId });
  const parsed = error ? null : documentsSchema.safeParse(data);
  return parsed?.success ? parsed.data : null;
}
