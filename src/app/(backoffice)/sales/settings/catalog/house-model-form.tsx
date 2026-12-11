import { useId } from "react";
import { brandLabels, type HouseModel } from "@/lib/sales/models";
import { ActionForm } from "@/app/(backoffice)/walkin/action-form";
import { checkRowClass } from "@/components/check-row";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { deleteHouseModel, saveHouseModel } from "./house-model-actions";

const counts = [["storeys", "จำนวนชั้น", 1, 10], ["bedrooms", "ห้องนอน", 0, 50], ["bathrooms", "ห้องน้ำ", 0, 50], ["parking", "ที่จอดรถ (คัน)", 0, 50]] as const;
const measures = [["usable_area_m2", "พื้นที่ใช้สอย (ตร.ม.)"], ["min_land_wah2", "ที่ดินขั้นต่ำ (ตร.ว.)"], ["frontage_m", "หน้ากว้าง (ม.)"], ["depth_m", "ความลึก (ม.)"]] as const;

export function HouseModelForm({ model, series, requestId }: { model?: HouseModel; series: string[]; requestId: string }) {
  const id = useId();
  const locked = model?.is_published ?? false;
  return <ActionForm action={saveHouseModel.bind(null, { id: model?.id ?? null, version: model?.version ?? null, requestId })}
    label={model ? "บันทึกแบบบ้าน" : "เพิ่มแบบบ้าน"} confirmUncheck={model && { name: "is_active", title: `ปิดใช้งานแบบบ้าน ${model.code}?`, confirmLabel: "ปิดใช้งาน",
      description: "แบบบ้านนี้จะไม่อยู่ในตัวเลือกของแปลงและหายจากหน้าเว็บ แปลงและงานขายเดิมที่ผูกไว้ยังผูกอยู่ เปิดใช้งานกลับได้ภายหลัง" }}>
    <div className="grid grid-cols-2 gap-4 max-[640px]:grid-cols-1">
      {locked ? <Field><FieldLabel htmlFor={`${id}-brand`}>แบรนด์</FieldLabel>
        <Input id={`${id}-brand`} readOnly value={brandLabels[model!.brand]} aria-describedby={`${id}-lock`} />
        <input type="hidden" name="brand" value={model!.brand} /></Field>
        : <fieldset className="grid gap-2"><legend className="mb-2 text-sm font-medium">แบรนด์</legend>
          {(["BAAN_KUNAPAP", "TARAVILLE"] as const).map(brand => <label key={brand} className={checkRowClass}>
            <input type="radio" name="brand" value={brand} required defaultChecked={model?.brand === brand} />{brandLabels[brand]}</label>)}
        </fieldset>}
      <Field><FieldLabel htmlFor={`${id}-code`}>รหัสแบบบ้าน</FieldLabel>
        <Input id={`${id}-code`} name="code" required maxLength={40} pattern="[A-Za-z0-9\-]+" readOnly={locked} defaultValue={model?.code}
          title="ตัวอักษรอังกฤษ ตัวเลข และ - เท่านั้น" aria-describedby={locked ? `${id}-lock` : `${id}-code-help`} />
        {!locked && <small id={`${id}-code-help`} className="text-sm text-muted-foreground">ตัวอักษรอังกฤษ ตัวเลข และ - เท่านั้น · รหัสนี้จะเป็นลิงก์บนเว็บ แก้ได้จนกว่าจะเผยแพร่ครั้งแรก</small>}</Field>
      {locked && <p id={`${id}-lock`} role="note" className="col-span-full text-sm text-muted-foreground">
        แบรนด์และรหัสถูกล็อกแล้ว เพราะเคยเผยแพร่บนเว็บ ถ้าลงผิด: ลบแบบบ้านนี้ (หรือปิดใช้งานถ้ามีงานใช้อยู่) แล้วสร้างแบบบ้านใหม่</p>}
      <Field><FieldLabel htmlFor={`${id}-name`}>ชื่อแบบบ้าน</FieldLabel><Input id={`${id}-name`} name="name" required maxLength={200} defaultValue={model?.name} /></Field>
      <Field><FieldLabel htmlFor={`${id}-series`}>ซีรีส์</FieldLabel>
        <Input id={`${id}-series`} name="series" maxLength={100} list={`${id}-series-list`} defaultValue={model?.series} />
        <datalist id={`${id}-series-list`}>{series.map(value => <option key={value} value={value} />)}</datalist></Field>
      {counts.map(([key, label, min, max]) => <Field key={key}><FieldLabel htmlFor={`${id}-${key}`}>{label}</FieldLabel>
        <Input id={`${id}-${key}`} name={key} type="number" min={min} max={max} step={1} defaultValue={model?.[key] ?? ""} /></Field>)}
      {measures.map(([key, label]) => <Field key={key}><FieldLabel htmlFor={`${id}-${key}`}>{label}</FieldLabel>
        <Input id={`${id}-${key}`} name={key} inputMode="decimal" maxLength={10} pattern="\d{1,7}(\.\d{1,2})?" title="ตัวเลข ทศนิยมไม่เกิน 2 ตำแหน่ง"
          defaultValue={model?.[key] ?? ""} /></Field>)}
    </div>
    <label className={checkRowClass}><input type="checkbox" name="is_active" defaultChecked={model?.is_active ?? true} />เปิดใช้งาน</label>
  </ActionForm>;
}

export function HouseModelDelete({ model, requestId }: { model: HouseModel; requestId: string }) {
  return <section className="mt-6 border-t pt-4" aria-label="ลบแบบบ้าน">
    <ActionForm action={deleteHouseModel.bind(null, { id: model.id, version: model.version, requestId })} label="ลบแบบบ้าน" pendingLabel="กำลังลบ…" destructive
      confirmSubmit={{ title: `ลบแบบบ้าน ${model.code} ถาวร?`, confirmLabel: "ลบถาวร",
        description: `${model.name} และหน้าเว็บของแบบนี้จะถูกลบ กู้คืนเองไม่ได้ ไฟล์รูปที่อัปโหลดแล้วยังเปิดจากลิงก์เดิมได้` }}>
      <p className="text-sm text-muted-foreground">ลบได้เฉพาะแบบบ้านที่ยังไม่มีบ้าน/แปลงหรืองานขายใช้อยู่</p>
    </ActionForm>
  </section>;
}
