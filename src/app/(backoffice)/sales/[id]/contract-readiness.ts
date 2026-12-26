import type { AgreementDetail } from "@/lib/sales/agreement-models";
import type { SalesCase } from "@/lib/sales/models";
import { contractPaperMissing, missingClause, pendingClause } from "@/lib/sales/contract-paper";
import { newerCustomer } from "@/lib/sales/paper-customer";
import { missingContractPrerequisite } from "@/lib/sales/contract-template";
import { guidance, type Fix } from "@/lib/errors/error-map";
import type { TaskData } from "./tasks/task-data";

type Document = AgreementDetail["documents"][number];
export type ReadinessItem = { id: string; title: string; detail: string; isOk: boolean; fix?: Fix };

/** Pre-lock checklist for a contract draft; each blocker comes from a rule the lock action already enforces. Company-level
 * items need the contract template, so without it only the document-level items are returned. */
export function contractReadiness({ sale, agreement, draft, template, isExecutive }: {
  sale: Pick<SalesCase, "id" | "brand" | "customer_snapshot">; agreement: AgreementDetail; draft: Document; template: TaskData["contractTemplate"]; isExecutive: boolean;
}): ReadinessItem[] {
  const editFix: Fix = { label: "แก้ในร่างสัญญา ›", href: `/sales/${sale.id}?task=edit-contract&row=${draft.id}` };
  const context = { brand: sale.brand, isExecutive };
  const isSynthetic = !!template?.is_synthetic;
  const paper = draft.payload.contract_paper;
  const missing = [...(paper ? contractPaperMissing(paper, isSynthetic) : []), ...(!draft.payload.start_date ? ["วันเริ่มก่อสร้าง"] : [])];
  const fields = missing.filter(label => label !== pendingClause && label !== missingClause);
  const reference = agreement.documents.find(doc => doc.id === draft.parent_id && doc.kind === "quotation" && doc.state === "accepted");
  const schedule = draft.payload.schedule_input;
  const items: ReadinessItem[] = [];
  if (reference) items.push({ id: "quotation", title: "ใบเสนอราคาที่ลูกค้ายอมรับ", isOk: true, detail: `${reference.number ?? "ใบเสนอราคา"} · ฉบับที่ ${reference.revision}` });
  if (schedule) {
    const isFull = schedule.reduce((sum, row) => sum + row.basis_points, 0) === 10000;
    items.push({ id: "schedule", title: "ตารางงวดรวม 100%", isOk: isFull, detail: isFull ? `${schedule.length} งวด` : "สัดส่วนงวดยังไม่รวม 100%", fix: isFull ? undefined : editFix });
  }
  const isPaperMissing = fields.length > 0 || (!paper && !isSynthetic);
  items.push({ id: "paper", title: "ข้อมูลคู่สัญญาและวันที่ครบ", isOk: !isPaperMissing,
    detail: isPaperMissing ? `ยังไม่กรอก: ${fields.length ? fields.join(" · ") : "ข้อมูลสัญญา"}` : "ข้อมูลที่จำเป็นครบ", fix: isPaperMissing ? editFix : undefined });
  // Known only here: the database locks what was saved.
  if (Object.keys(newerCustomer(sale, draft)).length) items.push({ id: "customer", title: "ข้อมูลลูกค้าตรงกับที่แก้ล่าสุด", isOk: false, detail: "ข้อมูลลูกค้าถูกแก้หลังบันทึกร่าง เปิดร่างแล้วบันทึกใหม่ก่อน", fix: editFix });
  const hasPending = missing.includes(pendingClause);
  const hasNone = missing.includes(missingClause);
  items.push({ id: "clauses", title: "ข้อสัญญา", isOk: !hasPending && !hasNone,
    detail: hasPending ? "ยังมีข้อสัญญาที่เป็นข้อความ “รอตรวจต้นฉบับ”" : hasNone ? "ยังไม่มีข้อสัญญา เพิ่มอย่างน้อย 1 ข้อ" : paper ? `${paper.extra_clauses.length} ข้อ` : "ไม่มีข้อที่ค้างตรวจ",
    fix: hasPending || hasNone ? editFix : undefined });
  if (paper && draft.payload.contract_text) items.push({ id: "outdated", title: "ร่างเป็นรูปแบบปัจจุบัน", isOk: false,
    detail: "ร่างนี้ยังมีข้อสัญญามาตรฐานแบบเดิม เปิดแก้แล้วบันทึกร่างอีกครั้ง", fix: editFix });
  if (!template) return items;
  const prerequisite = missingContractPrerequisite(template);
  const issuer = prerequisite === "issuer_configuration_required" ? guidance(prerequisite, context) : null;
  items.push({ id: "issuer", title: "ตั้งค่าบริษัทผู้ออกเอกสาร", isOk: !issuer, detail: issuer?.message ?? "ชื่อและที่อยู่บริษัทครบ", fix: issuer?.fix });
  return items;
}
