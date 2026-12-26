"use server";

import { z } from "zod";
import { requireStaff } from "@/lib/supabase/staff";
import { addressPartKeys, capabilitySchema, caseDetailSchema, locationKeys } from "@/lib/sales/models";
import { salesMutation } from "@/lib/sales/mutations";
import { parseMoney } from "@/lib/sales/money";
import type { ActionState } from "@/app/(backoffice)/walkin/action-form";

const optionalId = z.union([z.uuid(), z.literal("")]).transform(value => value || null);
const identity = z.object({ id: z.uuid(), version: z.number().int().positive().max(Number.MAX_SAFE_INTEGER), requestId: z.uuid() });
const invalid = { error: "กรุณาตรวจสอบข้อมูลในแบบฟอร์ม" };
const catalogIdentity = z.object({ id: z.uuid().nullable(), version: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).nullable(), requestId: z.uuid() });

export async function createCase(_state: ActionState, form: FormData): Promise<ActionState> {
  const session = await requireStaff(true);
  const parsed = z.object({ leadId: z.uuid(), projectId: optionalId, unitId: optionalId, customerId: optionalId, requestId: z.uuid() }).safeParse({
    leadId: form.get("lead_id"), unitId: form.get("unit_id") ?? "", customerId: form.get("customer_id") ?? "", requestId: form.get("request_id"),
    projectId: form.get("project_id") ?? "",
  });
  if (!parsed.success) return invalid;
  return salesMutation(session, "sales_create_case", {
    p_lead_id: parsed.data.leadId, p_project_id: parsed.data.projectId, p_unit_id: parsed.data.unitId,
    p_customer_id: parsed.data.customerId, p_request_id: parsed.data.requestId,
  }, "case", parsed.data.projectId ? "design" : undefined);
}

export async function setCapability(_state: ActionState, form: FormData): Promise<ActionState> {
  const session = await requireStaff(true);
  const parsed = capabilitySchema.extend({ staffId: z.uuid(), requestId: z.uuid() }).safeParse({
    action: form.get("capability"), enabled: form.get("enabled") === "true", scope: form.get("scope"),
    staffId: form.get("staff_id"), requestId: form.get("request_id"),
  });
  if (!parsed.success || !["true", "false"].includes(String(form.get("enabled")))) return invalid;
  return salesMutation(session, "sales_set_capability", {
    p_staff_id: parsed.data.staffId, p_action: parsed.data.action, p_scope: parsed.data.scope,
    p_enabled: parsed.data.enabled, p_request_id: parsed.data.requestId,
  }, `/sales/settings/permissions?staff=${parsed.data.staffId}`);
}

const addressPartsInput = z.object(Object.fromEntries(addressPartKeys.map(key => [key, z.string().trim().max(200)])));
const addressPartsOf = (form: FormData) => Object.fromEntries(addressPartKeys.map(key => [key, form.get(`address_${key}`) ?? ""]));

export async function saveCase(context: unknown, _state: ActionState, form: FormData): Promise<ActionState> {
  const session = await requireStaff(true);
  const parsed = identity.safeParse(context);
  if (!parsed.success) return invalid;
  const text = (key: string) => form.get(key) ?? "";
  const snapshot = z.object({ full_name: z.string().trim().min(1).max(200), phone: z.string().max(80), address: z.string().max(2000),
    nickname: z.string().max(200), salesperson: z.string().max(200),
    id_card_no: z.string().transform(value => value.replace(/[\s-]/g, "")).pipe(z.string().regex(/^(\d{13})?$/)),
    birth_date: z.union([z.iso.date(), z.literal("")]),
    address_parts: addressPartsInput,
  }).safeParse({ ...Object.fromEntries(["full_name", "phone", "address", "nickname", "salesperson", "id_card_no", "birth_date"].map(key => [key, text(key)])),
    address_parts: addressPartsOf(form) });
  const details = z.object({ model: z.string().max(200), stories: z.string().regex(/^\d{0,3}$/), bedrooms: z.string().regex(/^\d{0,3}$/),
    bathrooms: z.string().regex(/^\d{0,3}$/), usable_area: z.string().regex(/^(?:\d{1,9}(?:\.\d{1,3})?)?$/),
    land_area: z.string().regex(/^(?:\d{1,9}(?:\.\d{1,3})?)?$/), notes: z.string().max(5000) }).safeParse(Object.fromEntries(
      ["model", "stories", "bedrooms", "bathrooms", "usable_area", "land_area", "notes"].map(key => [key, text(key)])));
  // Name the field for the two formats staff most often get wrong (ADR 0088).
  const badField = snapshot.error?.issues[0]?.path[0];
  if (badField === "id_card_no") return { error: "เลขบัตรประชาชนต้องเป็นตัวเลข 13 หลัก (เว้นว่างได้ถ้ายังไม่มี)" };
  if (badField === "birth_date") return { error: "วันเกิดไม่ถูกต้อง กรุณาเลือกจากปฏิทิน" };
  if (!snapshot.success || !details.success) return invalid;
  let prices;
  try { prices = Object.fromEntries(["list_price", "promotion_price", "discount"].map(key => {
    const value = text(key); if (typeof value !== "string") throw new Error("invalid_money");
    return [`${key}_cents`, value.trim() ? parseMoney(value) : null];
  })); } catch { return { error: "กรอกยอดเงินเป็นบาท ทศนิยมไม่เกิน 2 ตำแหน่ง และต้องไม่ติดลบ" }; }
  const current = await session.supabase.rpc("sales_case_detail", { p_case_id: parsed.data.id });
  const existing = caseDetailSchema.safeParse(current.data);
  if (current.error || !existing.success || !existing.data.can_finance) return { error: "ไม่มีสิทธิ์โหลดข้อมูลการเงิน กรุณาเปิดหน้าใหม่" };
  if (existing.data.version !== parsed.data.version) return { error: "ข้อมูลเปลี่ยนแล้ว กรุณาเปิดหน้าใหม่ก่อนบันทึก" };
  return salesMutation(session, "sales_save_case", {
    p_case_id: parsed.data.id, p_expected_version: parsed.data.version, p_request_id: parsed.data.requestId,
    p_input: { ...prices, details: { ...existing.data.details, ...details.data }, customer_snapshot: snapshot.data },
  }, form.has("stay") ? "stay" : "case");
}

export async function saveContact(context: unknown, _state: ActionState, form: FormData): Promise<ActionState> {
  const session = await requireStaff(true);
  const parsed = identity.safeParse(context);
  const contact = z.object({ phone: z.string().trim().max(80), address: z.string().trim().max(2000), address_parts: addressPartsInput })
    .safeParse({ phone: form.get("phone") ?? "", address: form.get("address") ?? "", address_parts: addressPartsOf(form) });
  const reason = z.string().trim().min(1).max(1000).safeParse(form.get("reason"));
  if (!parsed.success || !contact.success) return invalid;
  if (!reason.success) return { error: "ใส่เหตุผลที่แก้ก่อน" };
  return salesMutation(session, "sales_change_customer_contact", {
    p_case_id: parsed.data.id, p_version: parsed.data.version, p_input: contact.data, p_reason: reason.data, p_request_id: parsed.data.requestId,
  }, form.has("stay") ? "stay" : "case");
}

export async function assignCase(context: unknown, _state: ActionState, form: FormData): Promise<ActionState> {
  const session = await requireStaff(true);
  const parsed = identity.extend({ responsibleId: z.uuid() }).safeParse({ ...Object(context), responsibleId: form.get("responsible_id") });
  if (!parsed.success) return invalid;
  return salesMutation(session, "sales_assign_case", {
    p_case_id: parsed.data.id, p_expected_version: parsed.data.version, p_responsible_id: parsed.data.responsibleId,
    p_request_id: parsed.data.requestId,
  }, "case");
}

// ADR 0076. Both dates are sent as they are in the form (a blank clears that date); the DB refuses none, future dates and bad states.
export async function recordHandover(context: unknown, _state: ActionState, form: FormData): Promise<ActionState> {
  const session = await requireStaff(true);
  const date = z.union([z.iso.date(), z.literal("")]).transform(value => value || null);
  const parsed = identity.safeParse(context);
  const dates = z.object({ transfer: date, handover: date }).safeParse({ transfer: form.get("transfer_date") ?? "", handover: form.get("handover_date") ?? "" });
  if (!parsed.success || !dates.success) return invalid;
  return salesMutation(session, "sales_record_handover", {
    p_case_id: parsed.data.id, p_version: parsed.data.version, p_transfer_date: dates.data.transfer, p_handover_date: dates.data.handover,
    p_request_id: parsed.data.requestId,
  }, "case");
}

export async function completeCase(context: unknown, _state: ActionState, form: FormData): Promise<ActionState> {
  const session = await requireStaff(true);
  const parsed = identity.safeParse(context);
  if (!parsed.success || form.get("confirmed") !== "on") return { error: "ติ๊กยืนยันการปิดโครงการก่อน" };
  return salesMutation(session, "sales_complete_case", {
    p_case_id: parsed.data.id, p_version: parsed.data.version, p_request_id: parsed.data.requestId,
  }, "case");
}

export async function saveDevelopment(context: unknown, _state: ActionState, form: FormData): Promise<ActionState> {
  const session = await requireStaff(true);
  const parsed = catalogIdentity.safeParse(context);
  const fields = z.object({ name: z.string().trim().min(1).max(200), address: z.string().max(2000),
    location: z.object(Object.fromEntries(locationKeys.map(key => [key, z.string().trim().max(200)]))) })
    .safeParse({ name: form.get("name"), address: form.get("address") ?? "", location: Object.fromEntries(locationKeys.map(key => [key, form.get(`location_${key}`) ?? ""])) });
  if (!parsed.success || !fields.success) return invalid;
  let landPrice;
  try { const raw = form.get("land_price_per_wah"); if (typeof raw !== "string") return invalid; landPrice = raw.trim() ? parseMoney(raw) : null; }
  catch { return { error: "กรอกยอดเงินเป็นบาท ทศนิยมไม่เกิน 2 ตำแหน่ง และต้องไม่ติดลบ" }; }
  return salesMutation(session, "sales_save_development", {
    p_id: parsed.data.id, p_expected_version: parsed.data.version, p_name: fields.data.name, p_address: fields.data.address,
    p_location: fields.data.location, p_land_price_per_wah_cents: landPrice,
    p_is_active: form.get("is_active") === "on", p_request_id: parsed.data.requestId,
  }, form.has("stay") ? "stay" : parsed.data.id ? `/sales/settings/catalog?project=${parsed.data.id}` : "/sales/settings/catalog");
}

export async function saveUnit(context: unknown, _state: ActionState, form: FormData): Promise<ActionState> {
  const session = await requireStaff(true);
  const parsed = catalogIdentity.extend({ developmentId: z.uuid() }).safeParse(context);
  const fields = z.object({ code: z.string().trim().min(1).max(80), house_model: z.union([z.literal(""), z.literal("legacy"), z.uuid()]),
    usable_area: z.string().regex(/^(?:\d{1,9}(?:\.\d{1,3})?)?$/), land_area: z.string().regex(/^(?:\d{1,9}(?:\.\d{1,3})?)?$/),
    layout: z.string().trim().max(500), build_status: z.string().trim().max(100),
    deed_no: z.string().trim().max(100), house_no: z.string().trim().max(100), moo: z.string().trim().max(100),
  }).safeParse(Object.fromEntries(["code", "house_model", "usable_area", "land_area", "layout", "build_status", "deed_no", "house_no", "moo"].map(key => [key, form.get(key) ?? ""])));
  if (!parsed.success || !fields.success) return invalid;
  let price;
  try { const raw = form.get("list_price"); if (typeof raw !== "string") return invalid; price = raw.trim() ? parseMoney(raw) : null; }
  catch { return { error: "กรอกยอดเงินเป็นบาท ทศนิยมไม่เกิน 2 ตำแหน่ง และต้องไม่ติดลบ" }; }
  const { data, error } = await session.supabase.rpc("sales_bootstrap");
  if (error) return { error: "โหลดข้อมูลบ้าน/แปลงไม่ได้ กรุณาลองใหม่" };
  const { bootstrapSchema } = await import("@/lib/sales/models");
  const existing = bootstrapSchema.safeParse(data);
  if (!existing.success || !existing.data.can_catalog) return { error: "คุณไม่มีสิทธิ์จัดการโครงการและบ้าน/แปลง" };
  const unit = existing.data.developments.flatMap(development => development.units).find(item => item.id === parsed.data.id);
  // "legacy" keeps an unlinked Plot's typed model text; a picked House Model makes the RPC write its code into details.model.
  const choice = fields.data.house_model;
  const legacyModel = typeof unit?.details.model === "string" ? unit.details.model : "";
  const houseModelId = choice === "" || choice === "legacy" ? null : choice;
  return salesMutation(session, "sales_save_unit", {
    p_id: parsed.data.id, p_expected_version: parsed.data.version, p_development_id: parsed.data.developmentId,
    p_code: fields.data.code, p_details: { ...unit?.details, model: choice === "legacy" ? legacyModel : "", usable_area: fields.data.usable_area, land_area: fields.data.land_area, layout: fields.data.layout, build_status: fields.data.build_status,
      deed_no: fields.data.deed_no, house_no: fields.data.house_no, moo: fields.data.moo },
    p_list_price_cents: price, p_is_active: form.get("is_active") === "on", p_house_model_id: houseModelId, p_request_id: parsed.data.requestId, p_is_finished: form.get("is_finished") === "on",
  }, form.has("stay") ? "stay" : `/sales/settings/catalog?project=${parsed.data.developmentId}`);
}
