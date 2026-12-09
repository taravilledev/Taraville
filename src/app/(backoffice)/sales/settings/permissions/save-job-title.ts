"use server";

import { z } from "zod";
import { requireStaff } from "@/lib/supabase/staff";
import { jobTitleSchema } from "@/lib/staff-labels";
import { salesMutation } from "@/lib/sales/mutations";
import type { ActionState } from "@/app/(backoffice)/walkin/action-form";

const input = z.object({ staffId: z.uuid(), requestId: z.uuid(), jobTitle: jobTitleSchema.or(z.literal("")) });

// ADR 0080: the job title is a label only; the RPC itself refuses anyone but an Executive.
export async function saveJobTitle(_state: ActionState, form: FormData): Promise<ActionState> {
  const parsed = input.safeParse({ staffId: form.get("staff_id"), requestId: form.get("request_id"), jobTitle: form.get("job_title") });
  if (!parsed.success) return { error: "ข้อมูลตำแหน่งไม่ถูกต้อง กรุณาโหลดหน้านี้ใหม่" };
  const session = await requireStaff(true);
  return salesMutation(session, "staff_set_job_title",
    { p_staff_id: parsed.data.staffId, p_job_title: parsed.data.jobTitle || null, p_request_id: parsed.data.requestId },
    `/sales/settings/permissions?staff=${parsed.data.staffId}`);
}
