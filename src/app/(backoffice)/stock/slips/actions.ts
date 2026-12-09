"use server";

import { requireStockStaff } from "@/lib/supabase/staff";
import { reverseDocument, type ReversalState } from "@/lib/stock/reversal";

// An issue slip only; a bill's auto slip goes with its bill (the RPC refuses it).
export async function reverseIssue(input: unknown): Promise<ReversalState> {
  return reverseDocument(await requireStockStaff(true), "stock_reverse_issue", "p_slip_id", input, id => `/stock/slips/${id}`);
}
