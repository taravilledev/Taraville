import { randomUUID } from "node:crypto";
import type { ReactNode } from "react";
import { salesBootstrap } from "@/lib/sales/queries";
import type { TaskName } from "@/lib/sales/tasks";
import { savePropertyContractForm, signPropertyContract } from "../../agreement-actions";
import { saveIssuer } from "../../money-actions";
import { readPropertyContract } from "../../documents/[id]/property-contract";
import { DevelopmentForm } from "../../settings/catalog/development-form";
import { CompanyForm } from "../../settings/issuers/company-form";
import { loadIssuer } from "../../settings/issuers/issuer-data";
import { CaseForm } from "../case-form";
import { BookingSummaryTask } from "./booking-summary-task";
import { ReserveTask } from "./case-tasks";
import { ClauseForm } from "./clause-form";
import { ContractForm, type Panel, type PanelName } from "./contract-form";
import type { Shut } from "./contract-places";
import { ChangeUnitTask } from "./exception-tasks";
import { idOf, type TaskData } from "./task-data";

const priceFields = ["list_price", "promotion_price", "discount", "model", "usable_area"];
const redoAll = "เปลี่ยนแล้วต้องทำสรุปการจองและสัญญาจองใหม่ ก่อนพิมพ์สัญญาจะซื้อจะขาย";

/** The sale contract with the form of every value it shows; someone without the right to a form is told who has it. */
export async function PropertyContractTask(data: TaskData) {
  const { sale, reservation, isExecutive, tasks = [] } = data;
  const { supabase, workspace } = await salesBootstrap();
  const [result, issuer] = await Promise.all([supabase.rpc("sales_property_contract_preview", { p_case_id: sale.id }), isExecutive ? loadIssuer(supabase, "TARAVILLE") : undefined]);
  if (result.error) throw new Error("โหลดสัญญาไม่ได้ กรุณาลองใหม่");
  const contract = readPropertyContract(result.data);
  const development = workspace.developments.find(item => item.units.some(unit => unit.id === contract.unit.id));
  const forbidden = (who: string): Shut => ({ why: `บัญชีของคุณแก้ส่วนนี้ไม่ได้ แจ้ง${who}ให้แก้ แล้วเปิดหน้านี้ใหม่` });
  const panel = (title: string, note: string, shut: Shut, form: ReactNode): Panel => form ? { title, note, form } : { title, shut };
  const forCase = (name: TaskName, form: ReactNode) => tasks.some(task => task.name === name) ? form : null;
  const preparer = forbidden("ผู้ที่มีสิทธิ์ทำเอกสารการเงิน"), catalog = forbidden("ผู้ที่มีสิทธิ์จัดการโครงการและแปลง"), executive = forbidden("ผู้บริหาร");
  const canPrepare = tasks.some(task => task.name === "edit-case");
  const noText: Shut = workspace.can_admin ? { why: "ยังไม่มีข้อความสัญญา ข้อ 4–13 ใส่ทั้งชุดได้ที่ตั้งค่าบริษัท", page: { href: "/sales/settings/issuers/contract?brand=TARAVILLE", label: "ไปใส่ข้อความสัญญา" } }
    : { why: "ยังไม่มีข้อความสัญญา ข้อ 4–13 แจ้งผู้บริหารให้ใส่ แล้วเปิดหน้านี้ใหม่" };
  const panels: Record<PanelName, Panel> = {
    sale: panel("แก้ข้อมูลการขาย", redoAll, preparer, forCase("edit-case", <CaseForm sale={sale} requestId={randomUUID()} only={priceFields} />)),
    unit: panel("เปลี่ยนแปลงที่จอง", "เปลี่ยนแล้วต้องทำสรุปการจองและสัญญาจองใหม่ และตรวจโฉนดของแปลงใหม่", canPrepare ? { why: "ตอนนี้ไม่มีแปลงว่างอื่นให้เปลี่ยน" } : preparer, forCase("change-unit", <ChangeUnitTask {...data} />)),
    summary: panel("บันทึกสรุปการจอง", "บันทึกใหม่แล้วต้องทำสัญญาจองใหม่ ก่อนพิมพ์สัญญาจะซื้อจะขาย", preparer, forCase("booking-summary", <BookingSummaryTask sale={sale} reservation={reservation} />)),
    reserve: panel("ทำสัญญาจอง", "ออกสัญญาจองฉบับใหม่แทนฉบับเดิม แล้วพิมพ์ให้ลูกค้าลงนาม", canPrepare ? { why: "ใส่ยอดจองในสรุปการจองก่อน จึงจะทำสัญญาจองได้" } : preparer, forCase("reserve", <ReserveTask {...data} />)),
    project: panel("แก้ไขโครงการหมู่บ้าน", "มีผลกับทุกแปลงในโครงการนี้ ถ้าเปลี่ยนชื่อโครงการ ต้องทำสรุปการจองและสัญญาจองใหม่", catalog, workspace.can_catalog && development ? <DevelopmentForm development={development} /> : null),
    company: panel("บริษัทผู้ออกเอกสาร", "มีผลกับเอกสารทุกฉบับที่พิมพ์หลังจากนี้ ฉบับที่ลงนามแล้วไม่เปลี่ยน", executive, issuer ? <CompanyForm brand="TARAVILLE" issuer={issuer} requestId={randomUUID()} /> : null),
    text: panel("แก้ข้อความสัญญา", "มีผลกับสัญญาทุกฉบับที่พิมพ์หลังจากนี้ ฉบับที่ลงนามแล้วไม่เปลี่ยน", contract.contract_text.trim() ? executive : noText,
      issuer && contract.contract_text.trim() ? <ClauseForm issuer={issuer} action={saveIssuer.bind(null, { brand: "TARAVILLE", version: issuer.version, requestId: randomUUID() })} /> : null),
  };
  return <ContractForm caseId={sale.id} facts={contract.facts} saved={contract.values} isSaved={contract.form !== null} needs={contract.needs} summaryId={contract.summary_id}
    unit={{ id: contract.unit.id, shut: contract.unit.can_edit ? null : catalog }} today={contract.document_date} panels={panels} bookingContractId={reservation?.booking_contract_id ?? null}
    save={savePropertyContractForm.bind(null, { ...idOf(sale), unitVersion: contract.unit.version })} sign={signPropertyContract.bind(null, idOf(sale))} />;
}
