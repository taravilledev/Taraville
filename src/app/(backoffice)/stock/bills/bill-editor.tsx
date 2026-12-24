"use client";

import { useState } from "react";
import { ActionForm, type ActionState } from "@/app/(backoffice)/walkin/action-form";
import { checkRowClass } from "@/components/check-row";
import { formHintClass } from "@/components/form-card";
import { noticeClass } from "@/components/notice";
import { secondaryActionClass } from "@/components/action-link-styles";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { formatThaiDate } from "@/lib/stock/opening-input";
import { BillHeaderFields, BillLineFields, BillSumFields, cleanHeader, useBillForm, wireLines, type EditorBill, type EditorHeader, type EditorSetup, type Row } from "./bill-fields";

type Action = (state: ActionState, data: FormData) => Promise<ActionState>;

export function BillEditor({ setup, bill, save, remove, confirm }: {
  setup: EditorSetup; bill: EditorBill; save: Action; remove: Action | null; confirm: Action | null;
}) {
  const form = useBillForm(setup, bill);
  const { header, rows, lookup } = form;
  const [allDest, setAllDest] = useState("");
  const [reviewing, setReviewing] = useState(false);
  const lines = JSON.stringify(wireLines(rows));
  const dirty = lines !== JSON.stringify(wireLines(bill.lines)) || JSON.stringify(cleanHeader(header)) !== JSON.stringify(cleanHeader(bill.header));

  return <>
    <ActionForm action={save} label="บันทึกร่าง">
      <input type="hidden" name="header" value={JSON.stringify(cleanHeader(header))} />
      <input type="hidden" name="lines" value={lines} />
      <h2>บิลจากร้าน</h2>
      <BillHeaderFields form={form} className="grid gap-3 min-[641px]:grid-cols-2" />

      <h2 className="mt-6">รายการสินค้า</h2>
      <p className={formHintClass}>ราคาต่อหน่วยกรอกตามที่พิมพ์ในบิล</p>
      {setup.canIssue && <div className="mb-4 flex flex-wrap items-end gap-2">
        <Field className="w-auto"><FieldLabel htmlFor="bill-all-dest">ของทุกบรรทัดไปที่</FieldLabel>
          <NativeSelect id="bill-all-dest" value={allDest} onChange={event => setAllDest(event.target.value)}>
            <option value="">เข้าคลัง</option>
            {setup.projects.map(project => <option key={project.id} value={project.id}>{project.label}{project.cancelled ? " (ยกเลิกแล้ว)" : ""}</option>)}
          </NativeSelect></Field>
        <button type="button" className={secondaryActionClass} onClick={() => form.setRows(list => list.map(row => ({ ...row, projectId: allDest, plotId: "" })))}>ใช้กับทุกบรรทัด</button>
      </div>}
      <BillLineFields form={form} destination={{ projectId: allDest, plotId: "" }} />

      <h2 className="mt-6">ยอดเงิน</h2>
      <BillSumFields form={form} />
    </ActionForm>

    {bill.id && remove && <details className="mt-4"><summary>ลบร่าง</summary>
      <p className={formHintClass}>ลบร่างนี้ถาวร เอากลับมาไม่ได้</p>
      <ActionForm action={remove} label="ลบร่าง" destructive><span /></ActionForm></details>}

    {bill.id && confirm && (dirty ? <p className={`${noticeClass} mt-4`}>มีการแก้ไขที่ยังไม่ได้บันทึก กด “บันทึกร่าง” ก่อนตรวจและยืนยัน</p>
      : !reviewing ? <button type="button" className={`${secondaryActionClass} mt-4`} onClick={() => setReviewing(true)}>ตรวจก่อนยืนยัน</button>
      : <Review setup={setup} rows={rows} header={header} duplicates={lookup.duplicates.length > 0} confirm={confirm} back={() => setReviewing(false)} />)}
  </>;
}

function Review({ setup, rows, header, duplicates, confirm, back }: {
  setup: EditorSetup; rows: Row[]; header: EditorHeader; duplicates: boolean; confirm: Action; back: () => void;
}) {
  const projectById = new Map(setup.projects.map(project => [project.id, project]));
  const name = (row: Row) => row.label ?? (row.kind === "material" ? setup.products.find(item => item.id === row.productId)?.name : row.kind === "expense" ? setup.categories.find(item => item.id === row.categoryId)?.label : "ส่วนลด") ?? "";
  const before = Boolean(setup.cutoverDate && header.billDate && header.billDate < setup.cutoverDate);
  const excluded = rows.filter(row => before && row.kind !== "expense" && !row.projectId);
  const lots = rows.filter(row => row.kind === "material" && !row.projectId && !excluded.includes(row));
  const projectIds = [...new Set(rows.filter(row => row.projectId && !excluded.includes(row)).map(row => row.projectId))];
  const cancelled = projectIds.map(id => projectById.get(id)).filter(project => project?.cancelled);
  return <ActionForm action={confirm} label="ยืนยันบิล" secondaryAction={{ label: "← กลับไปแก้", onClick: back }}>
    <h2 className="mt-4">ตรวจก่อนยืนยัน</h2>
    <ul>
      {lots.length > 0 && <li>เข้าคลัง {lots.length} ล็อต · {lots.map(name).join(", ")}</li>}
      {projectIds.map(id => <li key={id}>ออกใบเบิกอัตโนมัติให้ {projectById.get(id)?.label} · ลงต้นทุนโครงการนี้</li>)}
      {rows.some(row => !row.projectId && row.kind === "expense") && <li>ค่าใช้จ่ายของคลังลงเป็นค่าใช้จ่ายคลัง</li>}
    </ul>
    {duplicates && <label className={checkRowClass}><input type="checkbox" name="acknowledge_duplicate" required />ตรวจแล้ว ไม่ใช่บิลเดียวกัน</label>}
    {before && <div className={`${noticeClass} mt-3`}>
      <p>วันที่บิลก่อนวันสลับระบบ ({formatThaiDate(setup.cutoverDate!)}) · บรรทัดที่เข้าคลังจะไม่ถูกนับ เพราะของนั้นนับรวมในยอดยกมาแล้ว</p>
      {setup.isExecutive && excluded.map(row => <div key={row.key}>
        <label className={checkRowClass}><input type="checkbox" name={`override:${row.lineId}`} />นับบรรทัด “{name(row)}” เข้าคลัง (ของมาหลังวันนับ)</label>
        <Field><FieldLabel htmlFor={`reason-${row.lineId}`}>เหตุผล *</FieldLabel><Input id={`reason-${row.lineId}`} name={`reason:${row.lineId}`} maxLength={500} /></Field>
      </div>)}
    </div>}
    {cancelled.length > 0 && setup.isExecutive && <Field className="mt-3"><FieldLabel htmlFor="bill-late-reason">เหตุผลที่ลงบิลย้อนหลังให้โครงการที่ยกเลิกแล้ว *</FieldLabel>
      <Input id="bill-late-reason" name="late_reason" maxLength={500} required /></Field>}
    <p className={formHintClass}>ยืนยันแล้วแก้ไม่ได้ · ถ้าผิดต้องให้ผู้บริหารยกเลิกบิลแล้วคีย์ใหม่</p>
    <label className={checkRowClass}><input type="checkbox" name="confirm_operation" required />ยืนยันว่าบิลนี้ถูกต้อง</label>
  </ActionForm>;
}
