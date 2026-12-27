import { randomUUID } from "node:crypto";
import { ActionForm } from "@/app/(backoffice)/walkin/action-form";
import { checkRowClass } from "@/components/check-row";
import { formHintClass } from "@/components/form-card";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import type { StockProject } from "@/lib/stock/projects";
import { plotLabel } from "@/lib/stock/unit-price";
import { cancelStockProject, deactivatePlot, registerProject, savePlot, updateProject } from "./actions";

const siteHint = "ใช้ชื่อไซต์หรือแปลง ไม่ใช่ชื่อลูกค้า เพราะทีมสต็อกทุกคนเห็นชื่อนี้";

export function RegisterProjectForm() {
  return <ActionForm action={registerProject.bind(null, randomUUID())} label="ลงทะเบียนไซต์">
    <p className={formHintClass}>{siteHint}</p>
    <div className="grid gap-4">
      <Field><FieldLabel htmlFor="register-site">ชื่อไซต์</FieldLabel><Input id="register-site" name="site_name" required maxLength={200} /></Field>
      <Field><FieldLabel htmlFor="register-location">ที่ตั้ง</FieldLabel><Input id="register-location" name="location" maxLength={500} /></Field>
      <Field><FieldLabel htmlFor="register-plot">แปลงแรก (ไม่บังคับ)</FieldLabel><Input id="register-plot" name="first_plot" maxLength={100} /></Field>
    </div>
  </ActionForm>;
}

export function EditProjectForm({ project }: { project: StockProject }) {
  const ids = { projectId: project.id, version: project.version, requestId: randomUUID() };
  return <ActionForm action={updateProject.bind(null, ids)} label="บันทึกข้อมูลไซต์">
    <p className={formHintClass}>{siteHint}</p>
    <div className="grid gap-4">
      <Field><FieldLabel htmlFor="edit-site">ชื่อไซต์</FieldLabel>
        <Input id="edit-site" name="site_name" required={project.origin === "stock"} maxLength={200} defaultValue={project.site_name ?? ""} /></Field>
      <Field><FieldLabel htmlFor="edit-location">ที่ตั้ง</FieldLabel><Input id="edit-location" name="location" maxLength={500} defaultValue={project.location ?? ""} /></Field>
    </div>
  </ActionForm>;
}

export function AddPlotForm({ projectId }: { projectId: string }) {
  return <ActionForm action={savePlot.bind(null, { projectId, plotId: null, requestId: randomUUID() })} label="เพิ่มแปลง">
    <Field><FieldLabel htmlFor="add-plot">ชื่อแปลง</FieldLabel><Input id="add-plot" name="name" required maxLength={100} /></Field>
  </ActionForm>;
}

export function PlotRow({ projectId, plot, cost }: { projectId: string; plot: StockProject["plots"][number]; cost?: string }) {
  return <li className="grid gap-2 border-b py-4 last:border-b-0">
    {cost !== undefined && <p className="m-0 text-sm text-muted-foreground">ต้นทุนรวม {cost} บาท</p>}
    <ActionForm action={savePlot.bind(null, { projectId, plotId: plot.id, requestId: randomUUID() })} label="บันทึกชื่อ">
      <Field><FieldLabel htmlFor={`plot-${plot.id}`}>ชื่อแปลง</FieldLabel><Input id={`plot-${plot.id}`} name="name" required maxLength={100} defaultValue={plot.name} /></Field>
    </ActionForm>
    <details>
      <summary>ปิดใช้งานแปลง</summary>
      <ActionForm destructive label="ยืนยันปิดใช้งาน" action={deactivatePlot.bind(null, { projectId, plotId: plot.id, name: plot.name, requestId: randomUUID() })}>
        <p className={formHintClass}>แปลงที่ปิดแล้วจะไม่ขึ้นในรายการเลือก เปิดใช้อีกครั้งได้จากหน้านี้</p>
        <label className={checkRowClass}><input type="checkbox" name="confirm_operation" required />ยืนยันปิดใช้งาน{plotLabel(plot.name)}</label>
      </ActionForm>
    </details>
  </li>;
}

export function InactivePlotRow({ projectId, plot }: { projectId: string; plot: StockProject["plots"][number] }) {
  return <li className="flex flex-wrap items-center justify-between gap-2 border-b py-3 last:border-b-0">
    <span className="text-muted-foreground">{plot.name}</span>
    <ActionForm action={savePlot.bind(null, { projectId, plotId: plot.id, requestId: randomUUID() })} label="เปิดใช้อีกครั้ง" inline>
      <input type="hidden" name="name" value={plot.name} />
    </ActionForm>
  </li>;
}

export function CancelStockProjectForm({ project }: { project: StockProject }) {
  return <ActionForm destructive label="ยืนยันยกเลิกไซต์" action={cancelStockProject.bind(null, { projectId: project.id, version: project.version, requestId: randomUUID() })}>
    <Field><FieldLabel htmlFor="cancel-reason">เหตุผลการยกเลิก</FieldLabel><Input id="cancel-reason" name="reason" required maxLength={500} /></Field>
    <p className={formHintClass}>ยกเลิกแล้วย้อนกลับไม่ได้ รหัสเดิมยังอยู่ในประวัติ</p>
    <label className={checkRowClass}><input type="checkbox" name="confirm_operation" required />ยืนยันยกเลิกไซต์นี้</label>
  </ActionForm>;
}
