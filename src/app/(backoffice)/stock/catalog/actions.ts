"use server";

import { z } from "zod";
import { requireStockStaff } from "@/lib/supabase/staff";
import { salesMutation } from "@/lib/sales/mutations";
import type { ActionState } from "@/app/(backoffice)/walkin/action-form";

const invalid = { error: "กรุณาตรวจสอบข้อมูลในแบบฟอร์ม" };
const confirmFirst = { error: "กรุณายืนยันก่อนปิดใช้งาน" };
const executiveOnly = { error: "เฉพาะผู้บริหารเท่านั้นที่แก้หน่วยและหมวดค่าใช้จ่ายได้" };
const requestId = z.uuid();
const version = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
// The same context shape for every save: a new row has no id or version; a deactivate re-sends the shown values (as plots do).
const context = (versioned: boolean) => z.object({
  id: z.uuid().nullable(), version: versioned ? version.nullable() : z.null().optional(), requestId, isActive: z.boolean(),
});
const optional = (max: number) => z.string().trim().max(max);
const toCatalog = (tab: string) => `/stock/catalog?tab=${tab}` as const;

export async function saveUnit(ctx: unknown, _state: ActionState, form: FormData): Promise<ActionState> {
  const session = await requireStockStaff(true);
  if (session.staff.role !== "executive") return executiveOnly;
  const ids = context(false).safeParse(ctx);
  const label = z.string().trim().min(1).max(50).safeParse(form.get("label"));
  if (!ids.success || !label.success) return invalid;
  if (!ids.data.isActive && form.get("confirm_operation") !== "on") return confirmFirst;
  return salesMutation(session, "stock_save_unit", {
    p_id: ids.data.id, p_label: label.data, p_is_active: ids.data.isActive, p_request_id: ids.data.requestId,
  }, toCatalog("units"));
}

export async function saveExpenseCategory(ctx: unknown, _state: ActionState, form: FormData): Promise<ActionState> {
  const session = await requireStockStaff(true);
  if (session.staff.role !== "executive") return executiveOnly;
  const ids = context(false).safeParse(ctx);
  const label = z.string().trim().min(1).max(100).safeParse(form.get("label"));
  if (!ids.success || !label.success) return invalid;
  if (!ids.data.isActive && form.get("confirm_operation") !== "on") return confirmFirst;
  return salesMutation(session, "stock_save_expense_category", {
    p_id: ids.data.id, p_label: label.data, p_is_active: ids.data.isActive, p_request_id: ids.data.requestId,
  }, toCatalog("categories"));
}

export async function saveProduct(ctx: unknown, _state: ActionState, form: FormData): Promise<ActionState> {
  const session = await requireStockStaff(true);
  const ids = context(true).safeParse(ctx);
  const fields = z.object({
    name: z.string().trim().min(1).max(200), unitId: z.uuid(), decimals: z.string().regex(/^[0-3]$/).transform(Number),
  }).safeParse({ name: form.get("name"), unitId: form.get("unit_id"), decimals: form.get("qty_decimals") });
  if (!ids.success || !fields.success) return invalid;
  if (!ids.data.isActive && form.get("confirm_operation") !== "on") return confirmFirst;
  return salesMutation(session, "stock_save_product", {
    p_id: ids.data.id, p_name: fields.data.name, p_unit_id: fields.data.unitId, p_qty_decimals: fields.data.decimals,
    p_is_active: ids.data.isActive, p_version: ids.data.version ?? null, p_request_id: ids.data.requestId,
  }, toCatalog("products"));
}

export async function saveSupplier(ctx: unknown, _state: ActionState, form: FormData): Promise<ActionState> {
  const session = await requireStockStaff(true);
  const ids = context(true).safeParse(ctx);
  const fields = z.object({
    name: z.string().trim().min(1).max(200), taxId: optional(30), contact: optional(200), phone: optional(50), address: optional(500),
  }).safeParse({
    name: form.get("name"), taxId: form.get("tax_id") ?? "", contact: form.get("contact") ?? "", phone: form.get("phone") ?? "",
    address: form.get("address") ?? "",
  });
  if (!ids.success || !fields.success) return invalid;
  if (!ids.data.isActive && form.get("confirm_operation") !== "on") return confirmFirst;
  return salesMutation(session, "stock_save_supplier", {
    p_id: ids.data.id, p_name: fields.data.name, p_tax_id: fields.data.taxId, p_contact: fields.data.contact, p_phone: fields.data.phone,
    p_address: fields.data.address, p_is_active: ids.data.isActive, p_version: ids.data.version ?? null, p_request_id: ids.data.requestId,
  }, toCatalog("suppliers"));
}
