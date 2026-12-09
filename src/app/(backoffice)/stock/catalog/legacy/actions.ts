"use server";

import { randomUUID } from "node:crypto";
import { z } from "zod";
import { requireStockStaff } from "@/lib/supabase/staff";
import { salesMutation } from "@/lib/sales/mutations";
import { legacyHref, parseLegacyParams, LEGACY_KINDS } from "@/lib/stock/legacy-params";
import type { ActionState } from "@/app/(backoffice)/walkin/action-form";

const invalid = { error: "กรุณาเลือกรายการก่อน" };
const intents = { import: "stock_legacy_import", skip: "stock_legacy_skip", unskip: "stock_legacy_skip" } as const;

// One action for every button of the picker: the clicked button names the intent and, on a row, its one id; the bulk bar sends the ticked ids.
// The request id is made here per call; an import or skip of rows already in that state is a no-op, so a retry is safe without replaying one id.
export async function decideLegacy(_state: ActionState, form: FormData): Promise<ActionState> {
  const session = await requireStockStaff(true);
  // "import:<id>" from a row button, "import" from the bulk bar (then the ticked ids come as `id` fields).
  const [action, one] = String(form.get("act") ?? "").split(":");
  const intent = z.enum(["import", "skip", "unskip"]).safeParse(action);
  const kind = z.enum(LEGACY_KINDS).safeParse(form.get("kind"));
  const ids = z.uuid().array().min(1).max(200).safeParse(one ? [one] : form.getAll("id"));
  if (!intent.success || !kind.success || !ids.success) return invalid;
  // The list the person was on, so they land back on the same page and filter.
  const back = legacyHref(parseLegacyParams({ kind: kind.data, status: form.get("status"), sort: form.get("sort"), q: form.get("q"), page: form.get("page") }, [kind.data]));
  const destination = back as `/stock/${string}`;
  return intent.data === "import"
    ? salesMutation(session, intents.import, { p_kind: kind.data, p_ids: ids.data, p_request_id: randomUUID() }, destination)
    : salesMutation(session, intents[intent.data], { p_kind: kind.data, p_ids: ids.data, p_skip: intent.data === "skip", p_request_id: randomUUID() }, destination);
}
