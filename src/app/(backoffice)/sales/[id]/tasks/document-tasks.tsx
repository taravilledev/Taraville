import { useId } from "react";
import { ContractAddendumForm } from "./contract-addendum-form";
import { addContractAddendum, keepAddendumText } from "../../agreement-actions";
import { keptAddendumSchema } from "@/lib/sales/contract-paper";
import { salesBootstrap } from "@/lib/sales/queries";
import { ActionForm } from "@/app/(backoffice)/walkin/action-form";

import { acceptQuotation, issueQuotation, prepareContract, signContract, unlockContract } from "../../agreement-actions";
import { saveDesign } from "../../money-actions";
import { EvidenceUpload } from "../../evidence-upload";
import { QuotationEditor } from "./quotation-editor";
import { ContractWizard } from "./contract-wizard";
import Link from "next/link";
import { checkRowClass } from "@/components/check-row";
import { idOf, type TaskData } from "./task-data";
import { DesignPackages } from "./design-packages";
import { designFee, loadBkpPanels, preparer } from "./paper-panels";
import { RequoteForm } from "./requote-form";
import type { Panel } from "./use-paper-panels";
import { acceptedQuotations, type Quotation } from "@/lib/sales/contract-draft";
import { taskHref } from "@/lib/sales/tasks";
import { isFreeDesign } from "@/lib/sales/design-fees";
import { formatMoney } from "@/lib/sales/money";
import * as acceptance from "./quotation-acceptance-styles";
import { buttonVariants } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";

export function DesignTask({ sale, finance }: Pick<TaskData, "sale" | "finance">) {
  const plan = finance?.design_plan;
  return <ActionForm action={saveDesign.bind(null, idOf(sale, sale.id, finance?.version))} label="บันทึกค่าออกแบบ">
    <DesignPackages initialArea={plan ? plan.usable_area ?? "" : sale.house_brief?.usable_area ?? String(sale.details?.usable_area ?? "")} plan={plan} />
  </ActionForm>;
}

export async function IssueQuotationTask(data: TaskData) {
  const { sale, agreement, finance } = data;
  return <QuotationEditor sale={sale} agreement={agreement} designArea={finance?.design_plan?.usable_area} isDesignFree={!!finance?.design_plan && isFreeDesign(finance.design_plan.instalments)}
    issuerName={finance?.issuer?.legal_name ?? "บ้านคุณภาพ"} panels={await loadBkpPanels(data, designFee(data))} action={issueQuotation.bind(null, idOf(sale))} />;
}

export function AcceptQuotationTask({ sale, agreement, row }: Pick<TaskData, "sale" | "agreement" | "row">) {
  const document = agreement?.documents.find(doc => doc.id === row && doc.kind === "quotation");
  if (!document) return null;
  return <ActionForm action={acceptQuotation.bind(null, { ...idOf(sale, row), caseId: sale.id })} label="บันทึกลูกค้ายอมรับใบเสนอราคาฉบับนี้">
    <div className={acceptance.content}>
      <div className={acceptance.quote}><div><h3>{document.number ?? "ใบเสนอราคา"} · ฉบับที่ {document.revision}</h3>
        <p>{document.payload.paper?.customer_name ?? document.customer_snapshot?.full_name ?? sale.customer_name} · ยอดเสนอ {formatMoney(document.payload.total_cents ?? "0")} บาท</p></div>
        <Link className={buttonVariants({ variant: "outline", size: "auto" })} href={`/sales/documents/${document.id}`} prefetch={false} target="_blank" rel="noopener noreferrer">ดูใบเสนอราคาฉบับนี้ (แท็บใหม่)</Link></div>
      <div><p className={acceptance.help}>แนบภาพแชต LINE หรือเอกสารที่ยืนยันว่าลูกค้ายอมรับใบเสนอราคาฉบับนี้ ก่อนดำเนินการสัญญา</p>
        <EvidenceUpload caseId={sale.id} category="agreement" className={acceptance.evidence} /></div>
      <label className={acceptance.confirmation}><input type="checkbox" name="confirmed" required />ยืนยันว่าลูกค้ายอมรับใบเสนอราคาฉบับที่ {document.revision} ตามหลักฐานที่แนบแล้ว</label>
    </div>
  </ActionForm>;
}

/** The price and the house of a contract come from its quotation: a new edition, then its acceptance. Shut once a contract waits for its signature. */
function requotePanel({ sale, agreement, tasks = [] }: TaskData): Panel {
  const title = "แก้ราคาและแบบบ้าน", newest = (rows: Quotation[]) => rows.reduce<Quotation | undefined>((last, row) => !last || row.revision > last.revision ? row : last, undefined);
  const locked = tasks.find(task => task.name === "unlock-contract");
  if (locked) return { title, shut: { why: "มีสัญญาที่รอลงนามอยู่ ต้องปลดล็อกสัญญาก่อนจึงแก้ราคาได้", page: { href: taskHref(sale.id, "unlock-contract", locked.row), label: "ไปปลดล็อกสัญญา" } } };
  const accepted = agreement && newest(acceptedQuotations(agreement));
  if (!accepted || !tasks.some(task => task.name === "issue-quotation")) return { title, shut: preparer };
  const offered = newest(agreement.documents.filter(doc => doc.revision > accepted.revision && tasks.some(task => task.name === "accept-quotation" && task.row === doc.id))), from = offered ?? accepted;
  return { title: offered ? "บันทึกลูกค้ายอมรับใบเสนอราคา" : title, continues: "sales_issue_quotation",
    note: offered ? "บันทึกแล้วสัญญาจะใช้ราคาและแบบบ้านจากฉบับนี้" : `ออกเป็นใบเสนอราคาฉบับใหม่ ส่วนอื่นเหมือนฉบับที่ ${accepted.revision} แล้วแนบหลักฐานที่ลูกค้ายอมรับต่อในแผงนี้`,
    form: <RequoteForm key={from.id} sale={sale} from={from} action={issueQuotation.bind(null, idOf(sale))} accept={offered && <AcceptQuotationTask sale={sale} agreement={agreement} row={offered.id} />} /> };
}

export async function PrepareContractTask(data: TaskData) {
  const { sale, agreement, finance, row, contractTemplate } = data;
  if (!agreement) return null;
  const draft = agreement.documents.find(doc => doc.id === row && doc.state === "draft");
  const credit = finance?.payments.filter(payment => payment.kind === "design_fee")
    .reduce((sum, payment) => sum + BigInt(payment.totals.free_cents ?? "0"), BigInt(0)).toString() ?? "0";
  return <ContractWizard sale={sale} agreement={agreement} draftId={draft?.id} creditCents={credit} isDesignFree={!!finance?.design_plan && isFreeDesign(finance.design_plan.instalments)}
    contractDefaults={{ contractor_name: contractTemplate?.contractor_name ?? "", contractor_address: contractTemplate?.contractor_address ?? "" }}
    panels={{ ...await loadBkpPanels(data), sale: requotePanel(data) }}
    action={prepareContract.bind(null, { ...idOf(sale), documentId: draft?.id ?? null, documentVersion: draft?.version ?? null })} />;
}

export { LockContractTask } from "../contract-lock-view";

export function UnlockContractTask({ sale, agreement, row }: Pick<TaskData, "sale" | "agreement" | "row">) {
  const id = useId();
  const doc = agreement?.documents.find(item => item.id === row && item.state === "awaiting_signature");
  if (!doc) return null;
  return <ActionForm action={unlockContract.bind(null, { ...idOf(sale), documentId: doc.id, documentVersion: doc.version })} label="ปลดล็อกและสร้างร่างใหม่">
    <p>เลขที่ {doc.number} จะเก็บเป็นฉบับยกเลิก การล็อกร่างใหม่จะออกเลขใหม่</p>
    <Field><FieldLabel htmlFor={`${id}-reason`}>เหตุผลที่แก้ร่าง</FieldLabel><Textarea id={`${id}-reason`} name="reason" required maxLength={3000} /></Field>
    <label className={checkRowClass}><input type="checkbox" name="confirmed" required />ฉบับนี้ยังไม่ได้ลงนาม และยืนยันกลับไปแก้ร่าง</label>
  </ActionForm>;
}

export function SignContractTask({ sale, agreement, row }: Pick<TaskData, "sale" | "agreement" | "row">) {
  const document = agreement?.documents.find(doc => doc.id === row && doc.kind === "contract" && doc.state === "awaiting_signature");
  if (!document) return null;
  const scheduleCount = document.payload.schedule?.length ?? document.payload.schedule_input?.length;
  return <ActionForm action={signContract.bind(null, { ...idOf(sale, row), caseId: sale.id })} label="บันทึกลงนามสัญญาฉบับนี้">
    <div className={acceptance.content}>
      <div className={acceptance.quote}><div><h3>{document.number ?? "สัญญา"} · ฉบับที่ {document.revision}</h3>
        <p>{document.payload.customer?.full_name ?? document.customer_snapshot?.full_name ?? sale.customer_name}</p>
        <p>มูลค่าสัญญา {document.payload.total_cents == null ? "ยังไม่ระบุ" : `${formatMoney(document.payload.total_cents)} บาท`}
          {scheduleCount != null ? ` · ${scheduleCount} งวด` : ""} · รอลงนาม</p></div>
        <Link className={buttonVariants({ variant: "outline", size: "auto" })} href={`/sales/documents/${document.id}`} prefetch={false} target="_blank" rel="noopener noreferrer">เปิดสัญญาฉบับนี้ (แท็บใหม่)</Link>
      </div>
      <div><p className={acceptance.help}>เปิดตรวจเลขสัญญาและตารางงวดให้ตรงฉบับ แล้วแนบเอกสารที่ลงนามเรียบร้อยแล้ว</p>
        <EvidenceUpload caseId={sale.id} category="agreement" className={acceptance.evidence} title="สัญญาและตารางงวดที่ลงนามแล้ว" /></div>
      <label className={acceptance.confirmation}><input type="checkbox" name="confirmed" required />ตรวจสอบสัญญา {document.number ?? `ฉบับที่ ${document.revision}`} และตารางงวดที่ลงนามแล้ว ตรงกับหลักฐานที่อัปโหลด</label>
    </div>
  </ActionForm>;
}

export async function ContractAddendumTask({ sale, agreement, row }: TaskData) {
  const contract = agreement?.documents.find(doc => doc.id === row && doc.kind === "contract" && doc.state === "signed");
  if (!contract) return null;
  const { supabase } = await salesBootstrap();
  const { data, error } = await supabase.rpc("sales_addendum_draft", { p_contract_id: contract.id });
  if (error) throw new Error("โหลดข้อความที่เก็บไว้ไม่ได้ กรุณาลองใหม่");
  return <ContractAddendumForm contract={contract} caseId={sale.id} kept={keptAddendumSchema.parse(data)} keep={keepAddendumText.bind(null, contract.id)}
    action={addContractAddendum.bind(null, { ...idOf(sale, contract.id), caseId: sale.id })} />;
}
