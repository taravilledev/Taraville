"use server";

import { z } from "zod";
import { requireStaff } from "@/lib/supabase/staff";
import { salesMutation } from "@/lib/sales/mutations";
import { parseMoney } from "@/lib/sales/money";
import type { ActionState } from "@/app/(backoffice)/walkin/action-form";
import { expireHouseModels } from "@/lib/site/house-models";
import { webContentArgs } from "./web-content-fields";

const identity = z.object({
  kind: z.enum(["house_model", "development"]), targetId: z.uuid(),
  version: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).nullable(), requestId: z.uuid(),
});

export async function saveWebContent(context: unknown, _state: ActionState, form: FormData): Promise<ActionState> {
  const session = await requireStaff(true);
  const parsed = identity.safeParse(context);
  const args = parsed.success ? webContentArgs(parsed.data.kind, form) : null;
  if (!parsed.success || !args) return { error: "กรุณาตรวจสอบข้อมูลในแบบฟอร์ม" };
  const { startingPrice, ...rest } = args;
  return salesMutation(session, "sales_save_web_content", {
    ...rest, p_starting_price_cents: startingPrice && parseMoney(startingPrice), p_target_id: parsed.data.targetId, p_expected_version: parsed.data.version, p_request_id: parsed.data.requestId,
  }, parsed.data.kind === "house_model" ? "/sales/settings/catalog?view=models" : `/sales/settings/catalog?project=${parsed.data.targetId}`,
    undefined, () => { if (parsed.data.kind === "house_model") expireHouseModels(); }); // development content has no site consumer yet (#130)
}
