"use server";

import { z } from "zod";
import { requireStaff } from "@/lib/supabase/staff";
import { salesMutation } from "@/lib/sales/mutations";
import type { ActionState } from "@/app/(backoffice)/walkin/action-form";
import { expireHouseModels } from "@/lib/site/house-models";
import { houseModelArgs } from "./house-model-fields";

const identity = z.object({ id: z.uuid().nullable(), version: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).nullable(), requestId: z.uuid() });

export async function saveHouseModel(context: unknown, _state: ActionState, form: FormData): Promise<ActionState> {
  const session = await requireStaff(true);
  const parsed = identity.safeParse(context);
  const args = houseModelArgs(form);
  if (!parsed.success || !args) return { error: "กรุณาตรวจสอบข้อมูลในแบบฟอร์ม" };
  return salesMutation(session, "sales_save_house_model", {
    p_id: parsed.data.id, p_expected_version: parsed.data.version, p_request_id: parsed.data.requestId, ...args,
  }, "/sales/settings/catalog?view=models", undefined, expireHouseModels);
}
