"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { withSuccessFeedback } from "@/lib/action-feedback";
import { requireStockStaff } from "@/lib/supabase/staff";
import { salesFailure } from "@/lib/sales/mutations";
import { parseQuantity } from "@/lib/stock/opening-input";
import type { ActionState } from "@/app/(backoffice)/walkin/action-form";

const invalid = { error: "กรุณาตรวจข้อมูลในใบเบิก" };
const context = z.object({ requestId: z.uuid() });
const payload = z.object({
  projectId: z.uuid(), plotId: z.string(), note: z.string().max(500),
  lines: z.array(z.object({ productId: z.uuid(), quantity: z.string(), lotId: z.string() })).min(1).max(100),
});

// Confirms one warehouse issue. The new slip's id is only known after the RPC, so this redirects itself instead of using salesMutation.
export async function issueStock(ctx: unknown, _state: ActionState, form: FormData): Promise<ActionState> {
  const session = await requireStockStaff(true);
  const ids = context.safeParse(ctx);
  let raw: unknown;
  try { raw = JSON.parse(String(form.get("payload") ?? "")); } catch { return invalid; }
  const body = payload.safeParse(raw);
  if (!ids.success || !body.success) return invalid;
  const lines = [];
  for (const [index, line] of body.data.lines.entries()) {
    const quantity = parseQuantity(line.quantity, 3);
    if (!quantity) return { error: `บรรทัดที่ ${index + 1}: กรุณาใส่จำนวนมากกว่า 0 (ทศนิยมไม่เกิน 3 ตำแหน่ง)` };
    lines.push({ product_id: line.productId, quantity, ...(line.lotId ? { lot_id: line.lotId } : {}) });
  }
  const result = await session.supabase.rpc("stock_issue", {
    p_project_id: body.data.projectId, p_plot_id: body.data.plotId || null, p_note: body.data.note.trim() || null, p_lines: lines, p_request_id: ids.data.requestId,
  });
  if (result.error) return salesFailure(result.error, {}, session.staff);
  const saved = z.object({ id: z.uuid() }).safeParse(result.data);
  if (!saved.success) return { error: "เบิกแล้วแต่โหลดใบเบิกไม่ได้ กรุณาเปิดหน้าของในคลังใหม่" };
  revalidatePath("/stock", "layout");
  redirect(withSuccessFeedback(`/stock/slips/${saved.data.id}`, "stock_issue"));
}
