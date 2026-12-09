"use server";

import { z } from "zod";
import { requireStockStaff } from "@/lib/supabase/staff";
import { salesMutation } from "@/lib/sales/mutations";
import { parseMoney } from "@/lib/sales/money";
import { parseQuantity } from "@/lib/stock/opening-input";
import { reverseDocument, type ReversalState } from "@/lib/stock/reversal";
import type { ActionState } from "@/app/(backoffice)/walkin/action-form";

const invalid = { error: "กรุณาตรวจสอบข้อมูลในแบบฟอร์ม" };
const executiveOnly = { error: "ยอดยกมาจัดการได้เฉพาะผู้บริหาร" };
const version = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const draftContext = z.object({ id: z.uuid().nullable(), version: version.nullable(), requestId: z.uuid() });
const confirmContext = z.object({ id: z.uuid(), version, replacesId: z.uuid().nullable(), requestId: z.uuid() });
const formLines = z.array(z.object({ productId: z.uuid(), quantity: z.string(), preVat: z.string(), vat: z.string() })).max(2000);

// Money fields hold baht text; an empty cost stays null in a draft, an empty VAT is 0. A malformed amount fails the whole save.
const satang = (text: string) => { try { return parseMoney(text); } catch { return undefined; } };

export async function saveOpeningDraft(ctx: unknown, _state: ActionState, form: FormData): Promise<ActionState> {
  const session = await requireStockStaff(true);
  if (session.staff.role !== "executive") return executiveOnly;
  const ids = draftContext.safeParse(ctx);
  let raw: unknown;
  try { raw = JSON.parse(String(form.get("lines") ?? "[]")); } catch { return invalid; }
  const rows = formLines.safeParse(raw);
  if (!ids.success || !rows.success) return invalid;
  const lines = [];
  for (const row of rows.data) {
    const quantity = parseQuantity(row.quantity, 3);
    const preVat = row.preVat.trim() === "" ? null : satang(row.preVat);
    const vat = row.vat.trim() === "" ? "0" : satang(row.vat);
    if (!quantity || preVat === undefined || vat === undefined) return { error: "กรุณาตรวจสอบจำนวนและมูลค่าของแต่ละรายการ" };
    lines.push({ product_id: row.productId, quantity, pre_vat_cents: preVat, vat_cents: vat });
  }
  return salesMutation(session, "stock_save_opening_draft", {
    p_id: ids.data.id, p_version: ids.data.version, p_lines: lines, p_request_id: ids.data.requestId,
  }, "/stock/opening");
}

export async function confirmOpening(ctx: unknown, _state: ActionState, form: FormData): Promise<ActionState> {
  const session = await requireStockStaff(true);
  if (session.staff.role !== "executive") return executiveOnly;
  const ids = confirmContext.safeParse(ctx);
  if (!ids.success) return invalid;
  if (form.get("confirm_operation") !== "on") return { error: "กรุณายืนยันก่อนบันทึกยอดยกมา" };
  const reason = z.string().trim().max(500).safeParse(form.get("reason") ?? "");
  if (!reason.success || (ids.data.replacesId && !reason.data)) return { error: "กรุณาระบุเหตุผล (ไม่เกิน 500 ตัวอักษร)" };
  return salesMutation(session, "stock_confirm_opening", {
    p_id: ids.data.id, p_version: ids.data.version, p_replaces_opening_id: ids.data.replacesId,
    p_reason: ids.data.replacesId ? reason.data : null, p_request_id: ids.data.requestId,
  }, "/stock/opening");
}

export async function reverseOpening(input: unknown): Promise<ReversalState> {
  return reverseDocument(await requireStockStaff(true), "stock_reverse_opening", "p_opening_id", input, () => "/stock/opening");
}
