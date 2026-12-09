"use server";

import { z } from "zod";
import { requireStockStaff } from "@/lib/supabase/staff";
import { salesMutation } from "@/lib/sales/mutations";
import { percentToBp } from "@/lib/stock/opening-input";
import type { ActionState } from "@/app/(backoffice)/walkin/action-form";

const invalid = { error: "กรุณาตรวจสอบข้อมูลในแบบฟอร์ม" };
const executiveOnly = { error: "ตั้งค่าสต็อกได้เฉพาะผู้บริหาร" };
const context = z.object({ version: z.number().int().positive().max(Number.MAX_SAFE_INTEGER), requestId: z.uuid() });

export async function saveCutover(ctx: unknown, _state: ActionState, form: FormData): Promise<ActionState> {
  const session = await requireStockStaff(true);
  if (session.staff.role !== "executive") return executiveOnly;
  const ids = context.safeParse(ctx);
  const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).safeParse(form.get("cutover_date"));
  if (!ids.success || !date.success || Number.isNaN(Date.parse(date.data))) return invalid;
  return salesMutation(session, "stock_set_cutover", { p_date: date.data, p_version: ids.data.version, p_request_id: ids.data.requestId }, "/stock/settings");
}

export async function saveVatRate(ctx: unknown, _state: ActionState, form: FormData): Promise<ActionState> {
  const session = await requireStockStaff(true);
  if (session.staff.role !== "executive") return executiveOnly;
  const ids = context.safeParse(ctx);
  const bp = percentToBp(String(form.get("vat_rate") ?? ""));
  if (!ids.success || bp === null) return invalid;
  return salesMutation(session, "stock_set_vat_rate", { p_rate_bp: bp, p_version: ids.data.version, p_request_id: ids.data.requestId }, "/stock/settings");
}
