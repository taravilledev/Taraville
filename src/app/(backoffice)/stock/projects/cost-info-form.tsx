import { randomUUID } from "node:crypto";
import { ActionForm } from "@/app/(backoffice)/walkin/action-form";
import { checkRowClass } from "@/components/check-row";
import { formHintClass } from "@/components/form-card";
import { companyLabel } from "@/lib/stock/cost-view";
import type { StockProject } from "@/lib/stock/projects";
import { setProjectCostInfo } from "./actions";

/** One choice sets both sheet columns: a site of our own goes to the company's book, a customer's house to none. */
export function CostInfoForm({ project }: { project: StockProject }) {
  return <ActionForm action={setProjectCostInfo.bind(null, { projectId: project.id, version: project.version, requestId: randomUUID() })} label="บันทึกบริษัทและประเภท">
    <p className={formHintClass}>ใช้แยกยอดในหน้าค่าใช้จ่ายก่อสร้าง เปลี่ยนแล้วรายการเดิมของโครงการนี้จะย้ายตามทั้งหมด</p>
    <fieldset className="m-0 grid gap-2 border-0 p-0"><legend className="sr-only">บริษัทและประเภท</legend>
      <label className={checkRowClass}><input type="radio" name="cost_kind" value="development" required defaultChecked={project.cost_kind === "development"} />โครงการของ {companyLabel.BAAN_KUNAPAP}</label>
      <label className={checkRowClass}><input type="radio" name="cost_kind" value="customer_house" required defaultChecked={project.cost_kind === "customer_house"} />รับสร้างบ้านให้ลูกค้า</label>
    </fieldset>
  </ActionForm>;
}
