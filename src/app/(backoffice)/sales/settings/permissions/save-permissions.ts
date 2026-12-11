"use server";

import { randomUUID } from "node:crypto";
import { z } from "zod";
import { requireStaff } from "@/lib/supabase/staff";
import { capabilitySchema } from "@/lib/sales/models";
import { salesFailure, salesMutation } from "@/lib/sales/mutations";
import type { ActionState } from "@/app/(backoffice)/walkin/action-form";

const changeSchema = capabilitySchema.extend({ isReset: z.boolean().optional() });
const input = z.object({ staffId: z.uuid(), changes: changeSchema.array().min(1).max(40) });

// One call per change (each RPC handles one capability; a reset deletes the per-person row); the last call goes through salesMutation,
// which revalidates and redirects once. shortcut: not atomic — a failure part-way keeps the earlier changes; a batch RPC fixes that.
export async function savePermissions(_state: ActionState, form: FormData): Promise<ActionState> {
  let changes: unknown;
  try { changes = JSON.parse(String(form.get("changes"))); } catch { changes = null; }
  const parsed = input.safeParse({ staffId: form.get("staff_id"), changes });
  if (!parsed.success) return { error: "ข้อมูลสิทธิ์ไม่ถูกต้อง กรุณาโหลดหน้านี้ใหม่" };
  const session = await requireStaff(true);
  const request = (change: z.infer<typeof changeSchema>) => {
    const target = { p_staff_id: parsed.data.staffId, p_action: change.action, p_request_id: randomUUID() };
    return change.isReset ? { name: "sales_clear_capability", args: target }
      : { name: "sales_set_capability", args: { ...target, p_scope: change.scope, p_enabled: change.enabled } };
  };
  const all = parsed.data.changes;
  for (const [index, change] of all.slice(0, -1).entries()) {
    const call = request(change);
    const { error } = await session.supabase.rpc(call.name, call.args);
    if (!error) continue;
    const failure = salesFailure(error, call.args, session.staff);
    return index ? { ...failure, error: `${failure.error} (บันทึกไปแล้ว ${index} จาก ${all.length} รายการ)` } : failure;
  }
  const last = request(all[all.length - 1]);
  const result = await salesMutation(session, last.name, last.args, `/sales/settings/permissions?staff=${parsed.data.staffId}`);
  return all.length > 1 && result.error ? { ...result, error: `${result.error} (บันทึกไปแล้ว ${all.length - 1} จาก ${all.length} รายการ)` } : result;
}
