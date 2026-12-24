import "server-only";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { withSuccessFeedback } from "@/lib/action-feedback";
import { salesFailure } from "@/lib/sales/mutations";
import type { requireStockStaff } from "@/lib/supabase/staff";

/** What a reversal action returns when it fails, or when it stays on its page (`saved`). `dependents` lists the issue slips that block it (dependent_issues); `startHref` opens the first one with the way back. */
export type ReversalState = { error: string; saved?: string; dependents?: { id: string; number: string; items?: string[]; detail?: string }[]; startHref?: string };
const input = z.object({ id: z.uuid(), reason: z.string().trim().min(1).max(500), requestId: z.uuid() });

/** Calls one stock_reverse_* RPC and redirects to `destination` on success, unless that is "stay". dependent_issues carries slip numbers in `details` and their ids in `hint`. */
export async function reverseDocument(session: Awaited<ReturnType<typeof requireStockStaff>>, rpc: string, idParam: string, raw: unknown,
  destination: "stay" | ((id: string) => string)): Promise<ReversalState> {
  const parsed = input.safeParse(raw);
  if (!parsed.success) return { error: "กรุณาระบุเหตุผล 1 ถึง 500 ตัวอักษร" };
  const { error } = await session.supabase.rpc(rpc, { [idParam]: parsed.data.id, p_reason: parsed.data.reason, p_request_id: parsed.data.requestId });
  if (error) {
    const state: ReversalState = salesFailure(error, {}, session.staff);
    if (error.message === "dependent_issues") {
      const numbers = (error.details ?? "").split(","), ids = (error.hint ?? "").split(",");
      state.dependents = numbers.map((number, index) => ({ number, id: ids[index] })).filter(slip => slip.number && z.uuid().safeParse(slip.id).success);
    }
    return state;
  }
  revalidatePath("/stock", "layout");
  revalidatePath("/costs", "layout");
  if (destination === "stay") return { error: "", saved: rpc };
  redirect(withSuccessFeedback(destination(parsed.data.id), rpc));
}
