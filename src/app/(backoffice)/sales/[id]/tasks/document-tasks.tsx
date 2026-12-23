import { useId } from "react";
import { ContractAddendumForm } from "./contract-addendum-form";
import { addContractAddendum } from "../../agreement-actions";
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

export function IssueQuotationTask({ sale, agreement, finance }: TaskData) {
  return <QuotationEditor sale={sale} agreement={agreement} designArea={finance?.design_plan?.usable_area} isDesignFree={!!finance?.design_plan && isFreeDesign(finance.design_plan.instalments)}
    action={issueQuotation.bind(null, idOf(sale))} />;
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

export function PrepareContractTask({ sale, agreement, finance, row, contractTemplate }: TaskData) {
  if (!agreement) return null;
  const draft = agreement.documents.find(doc => doc.id === row && doc.state === "draft");
  const credit = finance?.payments.filter(payment => payment.kind === "design_fee")
    .reduce((sum, payment) => sum + BigInt(payment.totals.free_cents ?? "0"), BigInt(0)).toString() ?? "0";
  return <ContractWizard sale={sale} agreement={agreement} draftId={draft?.id} creditCents={credit} isDesignFree={!!finance?.design_plan && isFreeDesign(finance.design_plan.instalments)}
    contractDefaults={{ contractor_name: contractTemplate?.contractor_name ?? "", contractor_address: contractTemplate?.contractor_address ?? "" }}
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

export function ContractAddendumTask({ sale, agreement, row }: TaskData) {
  const contract = agreement?.documents.find(doc => doc.id === row && doc.kind === "contract" && doc.state === "signed");
  return contract ? <ContractAddendumForm contract={contract} caseId={sale.id}
    action={addContractAddendum.bind(null, { ...idOf(sale, contract.id), caseId: sale.id })} /> : null;
}
