import { randomUUID } from "node:crypto";
import { ActionForm } from "@/app/(backoffice)/walkin/action-form";
import { checkRowClass } from "@/components/check-row";
import { formHintClass } from "@/components/form-card";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import type { StockLabelled, StockProduct } from "@/lib/stock/catalog";
import { saveProduct } from "./actions";

type LabelAction = (ctx: unknown, state: { error: string }, form: FormData) => Promise<{ error: string }>;
const decimalOptions = [[0, "0 (จำนวนเต็ม)"], [1, "1 ตำแหน่ง"], [2, "2 ตำแหน่ง"], [3, "3 ตำแหน่ง"]] as const;

const bindLabelled = (save: LabelAction, id: string | null, isActive: boolean) => save.bind(null, { id, version: null, requestId: randomUUID(), isActive });

/** The add form for a unit or expense category; the page puts it in a drawer. `noun` is the Thai word shown in labels. */
export function AddLabelledForm({ save, noun, idPrefix, maxLength }: { save: LabelAction; noun: string; idPrefix: string; maxLength: number }) {
  return <ActionForm action={bindLabelled(save, null, true)} label={`เพิ่ม${noun}`}>
    <Field><FieldLabel htmlFor={`${idPrefix}-new`}>ชื่อ{noun}ใหม่</FieldLabel><Input id={`${idPrefix}-new`} name="label" required maxLength={maxLength} /></Field>
  </ActionForm>;
}

/** Units and expense categories: one list, rename / deactivate / reactivate. */
export function LabelledList({ items, save, noun, idPrefix, maxLength }: {
  items: StockLabelled[]; save: LabelAction; noun: string; idPrefix: string; maxLength: number;
}) {
  const active = items.filter(item => item.is_active);
  const inactive = items.filter(item => !item.is_active);
  const bind = (id: string, isActive: boolean) => bindLabelled(save, id, isActive);
  return <>
    {active.length === 0 ? <p className="mb-4 text-muted-foreground">ยังไม่มี{noun}</p> : <ul className="mb-4 list-none p-0">
      {active.map(item => <li key={item.id} className="grid gap-2 border-b py-4 last:border-b-0">
        <ActionForm action={bind(item.id, true)} label="บันทึกชื่อ">
          <Field><FieldLabel htmlFor={`${idPrefix}-${item.id}`}>ชื่อ{noun}</FieldLabel>
            <Input id={`${idPrefix}-${item.id}`} name="label" required maxLength={maxLength} defaultValue={item.label} /></Field>
        </ActionForm>
        <details>
          <summary>ปิดใช้งาน{noun}</summary>
          <ActionForm destructive label="ยืนยันปิดใช้งาน" action={bind(item.id, false)}>
            <input type="hidden" name="label" value={item.label} />
            <p className={formHintClass}>ที่ปิดแล้วจะไม่ขึ้นในรายการเลือก เปิดใช้อีกครั้งได้จากหน้านี้</p>
            <label className={checkRowClass}><input type="checkbox" name="confirm_operation" required />ยืนยันปิดใช้งาน {item.label}</label>
          </ActionForm>
        </details>
      </li>)}
    </ul>}
    {inactive.length > 0 && <>
      <h3 className="mt-6">{noun}ที่ปิดใช้งาน</h3>
      <ul className="list-none p-0">{inactive.map(item => <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 border-b py-3 last:border-b-0">
        <span className="text-muted-foreground">{item.label}</span>
        <ActionForm action={bind(item.id, true)} label="เปิดใช้อีกครั้ง" inline><input type="hidden" name="label" value={item.label} /></ActionForm>
      </li>)}</ul>
    </>}
  </>;
}

function UnitFields({ units, product, idPrefix }: { units: StockLabelled[]; product?: StockProduct; idPrefix: string }) {
  // A Product keeps its unit even after the unit is deactivated; every other choice is an active unit.
  const choices = units.filter(unit => unit.is_active || unit.id === product?.unit_id);
  return <div className="grid gap-4">
    <Field><FieldLabel htmlFor={`${idPrefix}-name`}>ชื่อสินค้า</FieldLabel>
      <Input id={`${idPrefix}-name`} name="name" required maxLength={200} defaultValue={product?.name ?? ""} /></Field>
    <Field><FieldLabel htmlFor={`${idPrefix}-unit`}>หน่วย</FieldLabel>
      <NativeSelect id={`${idPrefix}-unit`} name="unit_id" required defaultValue={product?.unit_id ?? ""}>
        {!product && <option value="" disabled>เลือกหน่วย</option>}
        {choices.map(unit => <option key={unit.id} value={unit.id}>{unit.label}{unit.is_active ? "" : " (ปิดใช้งาน)"}</option>)}
      </NativeSelect></Field>
    <Field><FieldLabel htmlFor={`${idPrefix}-decimals`}>ทศนิยมของจำนวน</FieldLabel>
      <NativeSelect id={`${idPrefix}-decimals`} name="qty_decimals" defaultValue={String(product?.qty_decimals ?? 0)}>
        {decimalOptions.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
      </NativeSelect></Field>
  </div>;
}

export function AddProductForm({ units }: { units: StockLabelled[] }) {
  return <ActionForm action={saveProduct.bind(null, { id: null, version: null, requestId: randomUUID(), isActive: true })} label="เพิ่มสินค้า">
    <UnitFields units={units} idPrefix="add-product" />
  </ActionForm>;
}

export function EditProductForm({ product, units }: { product: StockProduct; units: StockLabelled[] }) {
  const bind = (isActive: boolean) => saveProduct.bind(null, { id: product.id, version: product.version, requestId: randomUUID(), isActive });
  const hidden = <>
    <input type="hidden" name="name" value={product.name} />
    <input type="hidden" name="unit_id" value={product.unit_id} />
    <input type="hidden" name="qty_decimals" value={product.qty_decimals} />
  </>;
  return <>
    <ActionForm action={bind(product.is_active)} label="บันทึกสินค้า">
      <p className={formHintClass}>ลดทศนิยมของจำนวนหรือเปลี่ยนหน่วยได้ตอนนี้ เมื่อมีการรับของแล้วระบบจะไม่ให้ทำ</p>
      <UnitFields units={units} product={product} idPrefix="edit-product" />
    </ActionForm>
    {product.is_active
      ? <details className="mt-4">
        <summary>ปิดใช้งานสินค้า</summary>
        <ActionForm destructive label="ยืนยันปิดใช้งาน" action={bind(false)}>
          {hidden}
          <p className={formHintClass}>สินค้าที่ปิดแล้วจะไม่ขึ้นในรายการเลือก เปิดใช้อีกครั้งได้จากหน้านี้</p>
          <label className={checkRowClass}><input type="checkbox" name="confirm_operation" required />ยืนยันปิดใช้งาน {product.name}</label>
        </ActionForm>
      </details>
      : <div className="mt-4"><ActionForm action={bind(true)} label="เปิดใช้อีกครั้ง" inline>{hidden}</ActionForm></div>}
  </>;
}
