import { randomUUID } from "node:crypto";
import { requireStaff } from "@/lib/supabase/staff";
import { savePropertyContractForm, signPropertyContract } from "../../agreement-actions";
import { saveIssuer } from "../../money-actions";
import { readPropertyContract } from "../../documents/[id]/property-contract";
import { ReserveTask } from "./case-tasks";
import { ClauseForm } from "./clause-form";
import { ContractForm, type PanelName } from "./contract-form";
import type { Shut } from "./contract-places";
import { catalogManager, executive, loadPaperPanels, panel, preparer } from "./paper-panels";
import { idOf, type TaskData } from "./task-data";
import type { Panel } from "./use-paper-panels";

const beforePrinting = "ก่อนพิมพ์สัญญาจะซื้อจะขาย";

/** The sale contract with the form of every value it shows; someone without the right to a form is told who has it. */
export async function PropertyContractTask(data: TaskData) {
  const { sale, reservation, tasks = [] } = data;
  const { supabase } = await requireStaff();
  const [result, { panels: { sale: price, unit, summary, project, company }, workspace, issuer }] = await Promise.all([supabase.rpc("sales_property_contract_preview", { p_case_id: sale.id }),
    loadPaperPanels(data, { notes: { sale: `เปลี่ยนแล้วต้องทำสรุปการจองและสัญญาจองใหม่ ${beforePrinting}`, unit: "เปลี่ยนแล้วต้องทำสรุปการจองและสัญญาจองใหม่ และตรวจโฉนดของแปลงใหม่", summary: `บันทึกใหม่แล้วต้องทำสัญญาจองใหม่ ${beforePrinting}` } })]);
  if (result.error) throw new Error("โหลดสัญญาไม่ได้ กรุณาลองใหม่");
  const contract = readPropertyContract(result.data);
  const noText: Shut = workspace.can_admin ? { why: "ยังไม่มีข้อความสัญญา ข้อ 4–13 ใส่ทั้งชุดได้ที่ตั้งค่าบริษัท", page: { href: "/sales/settings/issuers/contract?brand=TARAVILLE", label: "ไปใส่ข้อความสัญญา" } }
    : { why: "ยังไม่มีข้อความสัญญา ข้อ 4–13 แจ้งผู้บริหารให้ใส่ แล้วเปิดหน้านี้ใหม่" };
  const panels: Record<PanelName, Panel> = { sale: price, unit, summary, project, company,
    reserve: panel("ทำสัญญาจอง", "ออกสัญญาจองฉบับใหม่แทนฉบับเดิม แล้วพิมพ์ให้ลูกค้าลงนาม", tasks.some(task => task.name === "edit-case") ? { why: "ใส่ยอดจองในสรุปการจองก่อน จึงจะทำสัญญาจองได้" } : preparer,
      tasks.some(task => task.name === "reserve") ? <ReserveTask {...data} /> : null),
    text: panel("แก้ข้อความสัญญา", "มีผลกับสัญญาทุกฉบับที่พิมพ์หลังจากนี้ ฉบับที่พิมพ์ไปแล้วหรือลงนามแล้วไม่เปลี่ยน", contract.contract_text.trim() ? executive : noText,
      issuer && contract.contract_text.trim() ? <ClauseForm issuer={issuer} action={saveIssuer.bind(null, { brand: "TARAVILLE", version: issuer.version, requestId: randomUUID() })} /> : null),
  };
  return <ContractForm caseId={sale.id} facts={contract.facts} printed={contract.printed} saved={contract.values} needs={contract.needs} summaryId={contract.summary_id}
    unit={{ id: contract.unit.id, shut: contract.unit.can_edit ? null : catalogManager }} today={contract.document_date} panels={panels} bookingContractId={reservation?.booking_contract_id ?? null}
    save={savePropertyContractForm.bind(null, { ...idOf(sale), unitVersion: contract.unit.version })} sign={signPropertyContract.bind(null, idOf(sale))} />;
}
