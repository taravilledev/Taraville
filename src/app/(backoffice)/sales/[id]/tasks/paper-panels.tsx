import { randomUUID } from "node:crypto";
import type { ReactNode } from "react";
import { addressPartKeys } from "@/lib/sales/models";
import { salesBootstrap } from "@/lib/sales/queries";
import { taskHref, taskLabels, type TaskName } from "@/lib/sales/tasks";
import type { PanelSource } from "../../documents/[id]/paper-word";
import { DevelopmentForm } from "../../settings/catalog/development-form";
import { UnitForm } from "../../settings/catalog/unit-form";
import { AccountsForm } from "../../settings/issuers/accounts-form";
import { CompanyForm } from "../../settings/issuers/company-form";
import { loadIssuer } from "../../settings/issuers/issuer-data";
import { CaseForm } from "../case-form";
import { ContactForm } from "../contact-form";
import { BookingSummaryTask } from "./booking-summary-task";
import type { Shut } from "./contract-places";
import { ChangeUnitTask } from "./exception-tasks";
import type { TaskData } from "./task-data";
import type { Panel } from "./use-paper-panels";

const customerFields = ["full_name", "nickname", "phone", "salesperson", "id_card_no", "birth_date", "address", ...addressPartKeys.map(key => `address_${key}`)];
const contactFields = ["phone", "address"];
export const priceFields = ["list_price", "promotion_price", "discount", "model", "usable_area"];
const redoAll = "เปลี่ยนแล้วต้องทำสรุปการจองและสัญญาจองใหม่";
const later = "ใช้กับเอกสารที่ออกหลังจากนี้ ฉบับที่ออกแล้วไม่เปลี่ยน";

export const forbidden = (who: string): Shut => ({ why: `บัญชีของคุณแก้ส่วนนี้ไม่ได้ แจ้ง${who}ให้แก้ แล้วเปิดหน้านี้ใหม่` });
export const preparer = forbidden("ผู้ที่มีสิทธิ์ทำเอกสารการเงิน"), catalogManager = forbidden("ผู้ที่มีสิทธิ์จัดการโครงการและแปลง"), executive = forbidden("ผู้บริหาร");
/** A form that is there opens; without one the word says why. */
export const panel = (title: string, note: string, shut: Shut, form: ReactNode): Panel => form ? { title, note, form } : { title, shut };

const hasSigned = ({ sale }: TaskData) => sale.status !== "draft" && sale.status !== "reserved";
const amendPage = ({ sale, tasks = [] }: TaskData) => tasks.some(task => task.name === "amend") ? { href: taskHref(sale.id, "amend"), label: "ไปทำข้อตกลงแก้ไขสัญญา" } : undefined;
export const signedDeal = (data: TaskData): Shut => ({ why: "มาจากสัญญาที่ลงนามแล้ว ถ้าตกลงเปลี่ยนกันให้ทำข้อตกลงแก้ไขสัญญา", page: amendPage(data) });

/** Signing leaves two things about a customer open, and only for papers made later (ADR 0096 decision 9). */
function signedCustomer({ sale, tasks = [] }: TaskData): Panel {
  const title = taskLabels["edit-contact"];
  if (sale.status === "cancelled") return { title, shut: { why: "โครงการนี้จบแล้ว ข้อมูลลูกค้าจึงแก้ไม่ได้" } };
  if (!tasks.some(task => task.name === "edit-contact")) return { title, shut: preparer };
  return { title, note: later, form: <ContactForm sale={sale} requestId={randomUUID()} />,
    only: { fields: contactFields, otherwise: { why: "ลงนามสัญญาแล้ว เปลี่ยนได้เฉพาะที่อยู่และเบอร์โทร ค่านี้เป็นไปตามสัญญา" } } };
}

/** Straight to the receipt when only one can be corrected; otherwise to the list to pick from. */
export function receiptPage({ sale, finance, tasks = [] }: TaskData) {
  if (!finance) return undefined;
  const issued = tasks.filter(task => task.name === "fix-receipt" && finance.documents.some(doc => doc.id === task.row && doc.state === "issued"));
  return issued.length === 1 ? { href: taskHref(sale.id, "fix-receipt", issued[0].row), label: "ไปแก้ใบเสร็จ" } : { href: `/sales/${sale.id}?tab=money`, label: "ไปดูใบเสร็จในการเงิน" };
}

/** The design fee a project agreed: open until it is billed or paid. */
export const designFee = ({ sale, tasks = [] }: TaskData): Panel => ({ title: "ค่าออกแบบ", shut: tasks.some(task => task.name === "design")
  ? { why: "มาจากค่าออกแบบที่กำหนดไว้ของโครงการนี้", page: { href: taskHref(sale.id, "design"), label: "ไปแก้ค่าออกแบบ" } }
  : { why: "ค่าออกแบบแก้ไม่ได้แล้ว เพราะโครงการนี้ออกใบแจ้งชำระหรือรับเงินค่าออกแบบไปแล้ว" } });

/** What the papers of both companies print from the same records: the customer, the company and the money already received. */
async function sharedPanels(data: TaskData, supabase: Awaited<ReturnType<typeof salesBootstrap>>["supabase"]) {
  const { sale, isExecutive, tasks = [] } = data;
  const issuer = isExecutive ? await loadIssuer(supabase, sale.brand) : undefined;
  return { issuer, panels: {
    customer: hasSigned(data) ? signedCustomer(data)
      : panel("แก้ข้อมูลลูกค้า", later, preparer, tasks.some(task => task.name === "edit-case") ? <CaseForm sale={sale} requestId={randomUUID()} only={customerFields} /> : null),
    company: panel("บริษัทผู้ออกเอกสาร", "มีผลกับเอกสารทุกฉบับที่พิมพ์หลังจากนี้ ฉบับที่ลงนามแล้วไม่เปลี่ยน", executive, issuer ? <CompanyForm brand={sale.brand} issuer={issuer} requestId={randomUUID()} /> : null),
    paid: { title: "เงินที่รับแล้ว", shut: { why: "รวมจากใบเสร็จที่ออกแล้ว ถ้าใบเสร็จผิดให้แก้ที่ใบเสร็จ", page: receiptPage(data) } },
  } satisfies Partial<Record<PanelSource, Panel>> };
}
/** The same for a Baan Kunapap receipt or invoice: it has no plot, its tax number and amounts come from the signed contract, unless `deal` says otherwise. */
export async function loadBkpPanels(data: TaskData, deal: Panel = { title: "ยอดและงวดตามที่ตกลงไว้", shut: signedDeal(data) }) {
  const { supabase } = await salesBootstrap();
  const { issuer, panels: { customer, ...panels } } = await sharedPanels(data, supabase);
  const accounts = panel("แก้ไขบัญชีรับเงิน", "มีผลกับใบวางบิลทุกใบที่ออกหลังจากนี้ ใบที่ออกแล้วไม่เปลี่ยน", { why: "ผู้บริหารเป็นคนแก้บัญชีรับเงิน แจ้งให้แก้ แล้วเปิดหน้านี้ใหม่" },
    issuer ? <AccountsForm brand={data.sale.brand} issuer={issuer} requestId={randomUUID()} /> : null);
  return { ...panels, deal, accounts, plot: { title: "แปลงที่", shut: { why: "งานของบ้านคุณภาพไม่มีเลขแปลง ช่องนี้จึงพิมพ์เป็นขีด" } } satisfies Panel,
    customer: customer.shut || customer.only ? customer : { ...customer, only: { fields: customerFields, otherwise: { why: "เลขนี้มาจากสัญญาก่อสร้างที่ลงนามแล้ว โครงการนี้ยังไม่ได้ลงนาม ช่องนี้จึงว่าง" } } } };
}

/**
 * The form behind every pulled word of a Taraville paper, or why it is shut (ADR 0096). Signing shuts the customer, the price, the plot and
 * the summary: from then on they change by an amendment. `notes` say what a change means for the paper that is open.
 */
export async function loadPaperPanels(data: TaskData, { saleFields = priceFields, notes = {} }: { saleFields?: string[]; notes?: Partial<Record<"sale" | "unit" | "summary", string>> } = {}) {
  const { sale, reservation, tasks = [] } = data;
  const { supabase, workspace } = await salesBootstrap();
  const { issuer, panels: shared } = await sharedPanels(data, supabase);
  const development = workspace.developments.find(item => item.units.some(unit => unit.id === sale.unit_id)), unit = development?.units.find(item => item.id === sale.unit_id);
  const can = (name: TaskName) => tasks.some(task => task.name === name);
  const isSigned = hasSigned(data);
  const pageOf = (name: TaskName, label: string) => can(name) ? { href: taskHref(sale.id, name), label } : undefined;

  const deal: Shut = isSigned ? signedDeal(data)
    : { why: "มาจากสัญญาจองที่ทำไว้ ถ้าตกลงยอดใหม่ ให้ทำสรุปการจองและสัญญาจองใหม่", page: pageOf("booking-summary", "ไปทำสรุปการจองใหม่") };
  const signedUnit: Shut = { ...deal, page: pageOf("change-unit", "ไปเปลี่ยนแปลงที่จอง") ?? deal.page };
  const noUnit: Shut = !can("edit-case") ? preparer : sale.status === "draft" ? { why: "เลือกแปลงไว้ตอนเปิดงานขาย เปลี่ยนได้หลังทำสัญญาจองแล้ว" } : { why: "ตอนนี้ไม่มีแปลงว่างอื่นให้เปลี่ยน" };
  const beforeSigning = (name: TaskName, form: ReactNode) => !isSigned && can(name) ? form : null;
  const panels = {
    ...shared,
    sale: panel("แก้ข้อมูลการขาย", notes.sale ?? redoAll, isSigned ? deal : preparer, beforeSigning("edit-case", <CaseForm sale={sale} requestId={randomUUID()} only={saleFields} />)),
    unit: panel("เปลี่ยนแปลงที่จอง", notes.unit ?? redoAll, isSigned ? signedUnit : noUnit, beforeSigning("change-unit", <ChangeUnitTask {...data} />)),
    summary: panel("บันทึกสรุปการจอง", notes.summary ?? "บันทึกใหม่แล้วต้องทำสัญญาจองใหม่", isSigned ? deal : preparer, beforeSigning("booking-summary", <BookingSummaryTask sale={sale} reservation={reservation} />)),
    plot: panel("แก้ข้อมูลแปลง", `ข้อมูลแปลงนี้${later}`, catalogManager, workspace.can_catalog && development && unit
      ? <UnitForm developmentId={development.id} unit={unit} models={workspace.house_models} requestId={randomUUID()} /> : null),
    project: panel("แก้ไขโครงการหมู่บ้าน", "มีผลกับทุกแปลงในโครงการนี้ ถ้าเปลี่ยนชื่อโครงการ ต้องทำสรุปการจองและสัญญาจองใหม่", catalogManager, workspace.can_catalog && development ? <DevelopmentForm development={development} /> : null),
    deal: { title: "ยอดและงวดตามที่ตกลงไว้", shut: deal },
  } satisfies Record<Exclude<PanelSource, "accounts">, Panel>;
  return { panels, workspace, issuer };
}
