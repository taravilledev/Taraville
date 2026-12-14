import { useId } from "react";
import type { z } from "zod";
import type { HouseModel, unitSchema } from "@/lib/sales/models";
import { formatMoney } from "@/lib/sales/money";
import { ActionForm } from "@/app/(backoffice)/walkin/action-form";
import { saveUnit } from "../../actions";
import { checkRowClass } from "@/components/check-row";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";

export function UnitForm({ developmentId, unit, models, requestId, backHref }: {
  developmentId: string; unit?: z.infer<typeof unitSchema>; models: HouseModel[]; requestId: string; backHref?: string;
}) {
  const id = useId();
  const detail = (key: string) => typeof unit?.details[key] === "string" ? unit.details[key] as string : "";
  const linked = unit?.house_model_id ?? null;
  // Plots link only to Taraville models; an inactive model stays listed only while it is this Plot's current link (ADR 0079).
  const options = models.filter(model => model.brand === "TARAVILLE" && (model.is_active || model.id === linked));
  const legacy = !linked && detail("model") ? detail("model") : "";
  return <ActionForm action={saveUnit.bind(null, { id: unit?.id ?? null, version: unit?.version ?? null, developmentId, requestId })} label={unit ? "บันทึกบ้าน/แปลง" : "เพิ่มบ้าน/แปลง"} secondaryAction={backHref ? { href: backHref, label: "ยกเลิก" } : undefined}>
    <div className="grid grid-cols-2 gap-4 max-[640px]:grid-cols-1">
      <Field><FieldLabel htmlFor={`${id}-code`}>เลขบ้าน/แปลง</FieldLabel><Input id={`${id}-code`} name="code" required maxLength={80} defaultValue={unit?.code} /></Field>
      <Field><FieldLabel htmlFor={`${id}-model`}>แบบบ้าน</FieldLabel>
        <NativeSelect id={`${id}-model`} name="house_model" defaultValue={linked ?? (legacy ? "legacy" : "")} aria-describedby={`${id}-model-help`}>
          <option value="">ไม่มีแบบบ้าน (ขายเฉพาะที่ดิน)</option>
          {legacy && <option value="legacy">ข้อความเดิม: {legacy} (ยังไม่ได้ผูกกับแบบบ้าน)</option>}
          {options.map(model => <option key={model.id} value={model.id}>{model.code} · {model.name}{model.is_active ? "" : " (ปิดใช้งาน)"}</option>)}
        </NativeSelect>
        <small id={`${id}-model-help`} className="text-sm text-muted-foreground">{options.length ? "เลือกจากแบบบ้านของธาราวิลล์ ใบสรุปการขายจะแสดงรหัสแบบนี้" : "ยังไม่มีแบบบ้านของธาราวิลล์ที่เปิดใช้งาน เพิ่มได้ที่แท็บ “แบบบ้าน”"}</small></Field>
      <Field><FieldLabel htmlFor={`${id}-usable_area`}>พื้นที่ใช้สอย (ตร.ม.)</FieldLabel><Input id={`${id}-usable_area`} name="usable_area" inputMode="decimal" maxLength={20} defaultValue={detail("usable_area")} /></Field>
      <Field><FieldLabel htmlFor={`${id}-land_area`}>เนื้อที่ดิน (ตร.ว.)</FieldLabel><Input id={`${id}-land_area`} name="land_area" inputMode="decimal" maxLength={20} defaultValue={detail("land_area")} /></Field>
      <Field><FieldLabel htmlFor={`${id}-deed_no`}>โฉนดเลขที่</FieldLabel><Input id={`${id}-deed_no`} name="deed_no" maxLength={100} defaultValue={detail("deed_no")} /></Field>
      <Field><FieldLabel htmlFor={`${id}-house_no`}>บ้านเลขที่</FieldLabel><Input id={`${id}-house_no`} name="house_no" maxLength={100} defaultValue={detail("house_no")} /></Field>
      <Field><FieldLabel htmlFor={`${id}-moo`}>หมู่ที่</FieldLabel><Input id={`${id}-moo`} name="moo" maxLength={100} defaultValue={detail("moo")} /></Field>
      <Field><FieldLabel htmlFor={`${id}-layout`}>ฟังก์ชันภายใน</FieldLabel><Input id={`${id}-layout`} name="layout" maxLength={500} defaultValue={detail("layout")} /></Field>
      <Field><FieldLabel htmlFor={`${id}-build_status`}>สถานะก่อสร้าง</FieldLabel><Input id={`${id}-build_status`} name="build_status" maxLength={100} placeholder="เช่น พร้อมเข้าอยู่, ก่อสร้าง 70%" defaultValue={detail("build_status")} /></Field>
      <Field><FieldLabel htmlFor={`${id}-list_price`}>ราคาทะเบียน (บาท)</FieldLabel><Input id={`${id}-list_price`} name="list_price" inputMode="decimal" defaultValue={unit?.list_price_cents != null ? formatMoney(unit.list_price_cents).replaceAll(",", "") : ""} /></Field>
    </div>
    <label className={checkRowClass}><input type="checkbox" name="is_active" defaultChecked={unit?.is_active ?? true} />เปิดใช้งาน</label>
    <label className={checkRowClass}><input type="checkbox" name="is_finished" defaultChecked={unit?.is_finished ?? false} />บ้านสร้างเสร็จแล้ว (บันทึกวันโอนได้)</label>
    <p className="text-sm text-muted-foreground">การแก้ราคาทะเบียนไม่เปลี่ยนราคาหรือเอกสารของรายการขายที่เปิดไว้แล้ว</p>
  </ActionForm>;
}
