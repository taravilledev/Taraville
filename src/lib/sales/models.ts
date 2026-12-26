import { z } from "zod";
import type { StatusTone } from "@/components/status";
import type { Refund } from "./refund-models";

export const brandSchema = z.enum(["BAAN_KUNAPAP", "TARAVILLE"]);
const version = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const money = z.string().regex(/^\d+$/).nullable();
export const capabilityLabels = {
  "case.view": "ดูงาน/รายการขาย", "case.create": "เปิดงาน/รายการขาย", "case.edit": "แก้ข้อมูลงาน",
  "financial.view": "ดูข้อมูลและเอกสารการเงิน", "financial.prepare": "เตรียมข้อมูลและเงื่อนไขการขาย",
  "financial.confirm": "ยืนยันรับเงินจริง", "receipt.issue": "ออกใบเสร็จ", "receipt.cancel": "ยกเลิก/แก้เอกสารใบเสร็จ",
  "refund.request": "ขอคืนเงิน", "refund.approve": "อนุมัติคืนเงิน", "refund.pay": "บันทึกจ่ายคืน",
  "contract.sign": "บันทึกเซ็นสัญญา", "contract.amend": "แก้ไขข้อตกลงหลังเซ็น", "contract.cancel": "ยกเลิกสัญญา",
  "billing.issue": "ออกใบแจ้งชำระ", "acceptance.record": "บันทึกตรวจรับงาน", "catalog.manage": "จัดการโครงการหมู่บ้านและบ้าน/แปลง", "website.manage": "จัดการเนื้อหาหน้าเว็บไซต์",
  "stock.view": "ดูสินค้าและของในคลัง", "stock.cost_view": "ดูต้นทุนและยอดเงินในบิลซื้อ", "stock.receive": "ทำและยืนยันบิลซื้อ",
  "stock.issue": "เบิกสินค้า", "stock.product.maintain": "จัดการสินค้า", "stock.supplier.maintain": "จัดการผู้ขาย",
  "stock.project.maintain": "จัดการไซต์ก่อสร้าง",
} as const;
export type Capability = keyof typeof capabilityLabels;
export const capabilitySchema = z.object({ action: z.enum(Object.keys(capabilityLabels) as [Capability, ...Capability[]]), enabled: z.boolean(), scope: z.enum(["own", "all"]) });
// Stored grant rows: an action this build does not know (a newer migration, or a code rollback) is skipped, not fatal for the page.
export const storedCapabilitiesSchema = z.object({ action: z.string() }).loose().array()
  .transform(rows => rows.filter(row => Object.hasOwn(capabilityLabels, row.action))).pipe(capabilitySchema.array());
export const locationKeys = ["soi", "road", "subdistrict", "district", "province"] as const;
export const addressPartKeys = ["house_no", "moo", "soi", "road", "subdistrict", "district", "province"] as const;
export const addressPartLabels = { house_no: "บ้านเลขที่", moo: "หมู่ที่", soi: "ซอย", road: "ถนน", subdistrict: "ตำบล/แขวง", district: "อำเภอ/เขต", province: "จังหวัด" } as const;
const part = z.string().default("");
export const addressPartsSchema = z.object({ house_no: part, moo: part, soi: part, road: part, subdistrict: part, district: part, province: part });
// Writers require a name, but the DB only checks the snapshot is an object; a blank name must not crash the page.
export const customerSnapshotSchema = z.object({ full_name: z.string().default(""), phone: z.string().default(""), address: z.string().default(""), nickname: z.string().default(""), salesperson: z.string().default(""),
  // ADR 0088: printed on the reservation and sale contracts.
  id_card_no: z.string().optional(), birth_date: z.string().optional(), address_parts: addressPartsSchema.optional(),
  // Only on a Baan Kunapap invoice or receipt issued since ADR 0096 decision 12: the ID card number of the signed contract.
  tax_id: z.string().optional() });
export type CustomerSnapshot = z.infer<typeof customerSnapshotSchema>;
export const caseSummarySchema = z.object({
  id: z.uuid(), code: z.string(), brand: brandSchema, lead_id: z.uuid(), responsible_id: z.uuid(),
  status: z.enum(["draft", "reserved", "contracted", "completed", "cancelled"]),
  version, customer_name: z.string().nullable().transform(name => name ?? ""), can_finance: z.boolean(),
});
export const unitSchema = z.object({ id: z.uuid(), code: z.string(), details: z.record(z.string(), z.unknown()), list_price_cents: money, is_active: z.boolean(), is_finished: z.boolean().optional(), is_available: z.boolean(), version,
  house_model_id: z.uuid().nullish() }); // nullish: from 20261210110000
export const developmentSchema = z.object({ id: z.uuid(), name: z.string(), address: z.string(),
  location: z.record(z.string(), z.string()).optional(), land_price_per_wah_cents: money.optional(), is_active: z.boolean(), version, units: unitSchema.array() });
const measure = z.string().regex(/^\d+(?:\.\d+)?$/).nullable();
const rooms = z.number().int().nonnegative().nullable();
export const houseModelSchema = z.object({
  id: z.uuid(), brand: brandSchema, code: z.string(), name: z.string(), series: z.string(), storeys: rooms, bedrooms: rooms, bathrooms: rooms, parking: rooms,
  usable_area_m2: measure, min_land_wah2: measure, frontage_m: measure, depth_m: measure, is_active: z.boolean(), is_published: z.boolean(), version,
});
export type HouseModel = z.infer<typeof houseModelSchema>;
export const houseModelOptionSchema = houseModelSchema.pick({ id: true, code: true, name: true, storeys: true, bedrooms: true, bathrooms: true, usable_area_m2: true, is_active: true });
export type HouseModelOption = z.infer<typeof houseModelOptionSchema>;
const count = z.number().int().nonnegative();
// Facts from private.sales_case_facts that projectProgress()/nextStep() read (ADR 0064).
export const caseFactsSchema = z.object({
  waiting_since: z.string().nullish(), pending: count, acceptance: count, refunds: count, overdue: count, designOutstanding: z.boolean().optional(),
  input: z.object({
    hasNetPrice: z.boolean(), hasSummary: z.boolean(), hasBookingContract: z.boolean().default(false), isPlotTaken: z.boolean().default(false), isHouseFinished: z.boolean().default(false), hasSettlement: z.boolean().default(false), isBookingPaid: z.boolean().default(false), isBookingDue: z.boolean(), hasDesignPlan: z.boolean(),
    pendingPayments: count, refundsToAct: count, plotHeld: z.boolean(), isSettled: z.boolean(),
    // ADR 0076, from 20261207110000; absent before that migration, which reads as "not recorded" and "may not close".
    hasHandover: z.boolean().default(false), canComplete: z.boolean().default(false),
    quotations: z.object({ offered: count, accepted: count, offeredId: z.uuid().nullish() }),
    contract: z.enum(["none", "draft", "awaiting", "signed"]), contractId: z.uuid().nullish(),
    instalment: z.object({ id: z.uuid(), label: z.string(), needsAcceptance: z.boolean(), accepted: z.boolean(),
      hasInvoice: z.boolean(), outstanding: z.boolean(), isCreditCovered: z.boolean() }).nullable(),
    // BKP only, from 20261121090200; absent before that migration, which only drops the design-fee step.
    design: z.object({ canCollect: z.boolean(), feesPaid: z.boolean(), hasQuotation: z.boolean(),
      instalments: z.object({ amount: z.string().regex(/^\d+$/), bill: z.enum(["none", "open", "settled"]), billId: z.uuid().nullish().transform(id => id ?? undefined) }).array(),
    }).nullish().transform(design => design ?? undefined),
  }),
});
export type CaseFacts = z.infer<typeof caseFactsSchema>;
export const caseListRowSchema = caseSummarySchema.extend({
  // Defaults keep /sales working on a DB without 20261121090000, so the code can deploy before the migration.
  detail: z.string().nullable(), owner: z.string().default(""), updated_at: z.string().nullable().default(null),
  permissions: z.record(z.string(), z.boolean()).nullable().default(null), facts: caseFactsSchema.nullable().default(null),
});
export type CaseListRow = z.infer<typeof caseListRowSchema>;
export const bootstrapSchema = z.object({
  actor: z.object({ id: z.uuid(), full_name: z.string(), role: z.enum(["sale", "executive"]), job_title: z.enum(["sales", "stock", "marketing", "accounting", "other"]).nullish() }),
  cases: caseSummarySchema.array(),
  leads: z.object({ id: z.uuid(), brand: brandSchema, full_name: z.string(), owner_id: z.uuid(), project_id: z.uuid().nullable(), project_code: z.string().nullable() }).array(),
  customers: z.object({ id: z.uuid(), brand: brandSchema, full_name: z.string(), phone: z.string() }).array(),
  developments: developmentSchema.array(),
  // From 20261209100000; the default keeps the app working on a DB without that migration.
  house_models: houseModelSchema.array().default([]),
  staff: z.object({ id: z.uuid(), full_name: z.string(), role: z.enum(["sale", "executive"]), job_title: z.enum(["sales", "stock", "marketing", "accounting", "other"]).nullish(), is_active: z.boolean(), capabilities: storedCapabilitiesSchema }).array(),
  can_admin: z.boolean(), can_catalog: z.boolean(), can_website: z.boolean(),
});
export const caseDetailSchema = caseSummarySchema.extend({
  project_id: z.uuid().nullable(), unit_id: z.uuid().nullable(), customer_id: z.uuid(),
  responsible_name: z.string(), lead_owner_name: z.string(), can_edit: z.boolean(), can_assign: z.boolean(),
  permissions: z.record(z.string(), z.boolean()), customer_snapshot: customerSnapshotSchema.optional(),
  details: z.record(z.string(), z.unknown()).optional(), list_price_cents: money.optional(),
  promotion_price_cents: money.optional(), discount_cents: money.optional(), net_price_cents: money.optional(),
  unit_label: z.string().nullish(),
  // ADR 0076, 0097: the land-office transfer (always null for BKP) and the house handover; can_complete = the viewer is an executive.
  transfer_date: z.iso.date().nullable().default(null), handover_date: z.iso.date().nullable().default(null), can_complete: z.boolean().default(false),
  house_brief: z.record(z.string(), z.string()).nullish(),
  // ADR 0082: BKP only, with financial.view; options = active BKP models plus the current link.
  house_model_id: z.uuid().nullish(), house_model_options: houseModelOptionSchema.array().nullish(),
});
export type SalesBootstrap = z.infer<typeof bootstrapSchema>;
export type SalesCase = z.infer<typeof caseDetailSchema>;
export const brandLabels = { BAAN_KUNAPAP: "บ้านคุณภาพ", TARAVILLE: "ธาราวิลล์" };
export const caseStatusLabels = { draft: "เตรียมข้อมูล", reserved: "จองแล้ว", contracted: "ทำสัญญาแล้ว", completed: "ปิดโครงการแล้ว", cancelled: "ยกเลิก" };
export type CaseStatus = keyof typeof caseStatusLabels;
export const caseStatusTones: Record<CaseStatus, StatusTone> = { draft: "progress", reserved: "progress", contracted: "progress", completed: "success", cancelled: "inactive" };
export const refundStates: Record<Refund["state"], { label: string; tone: StatusTone }> = {
  pending: { label: "รออนุมัติ", tone: "waiting" }, approved: { label: "อนุมัติ รอจ่าย", tone: "waiting" }, paid: { label: "จ่ายคืนแล้ว", tone: "success" },
  rejected: { label: "ไม่อนุมัติ", tone: "fix" }, withdrawn: { label: "ถอนคำขอ", tone: "inactive" },
};
export const workQueueKinds = { payment_pending: "เงินเข้ารอยืนยัน", refund_pending: "คำขอคืนเงินรออนุมัติ", refund_approved: "อนุมัติคืนเงินแล้ว รอจ่ายจริง", acceptance: "รอตรวจรับงาน", design_fee: "ค่าแบบค้าง" };
export const workQueueSchema = z.object({ case_id: z.uuid(), code: z.string(), brand: brandSchema, customer_name: z.string().nullable(),
  kind: z.enum(["payment_pending", "refund_pending", "refund_approved", "acceptance", "design_fee"]), count: z.number().int(), since: z.string(),
  overdue: z.number().int().default(0) }).array();
