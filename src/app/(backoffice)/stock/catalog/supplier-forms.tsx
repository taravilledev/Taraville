import { randomUUID } from "node:crypto";
import { ActionForm } from "@/app/(backoffice)/walkin/action-form";
import { checkRowClass } from "@/components/check-row";
import { formHintClass } from "@/components/form-card";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import type { StockSupplier } from "@/lib/stock/catalog";
import { saveSupplier } from "./actions";

function SupplierFields({ supplier, idPrefix }: { supplier?: StockSupplier; idPrefix: string }) {
  return <div className="grid gap-4">
    <Field><FieldLabel htmlFor={`${idPrefix}-name`}>ชื่อผู้ขาย</FieldLabel>
      <Input id={`${idPrefix}-name`} name="name" required maxLength={200} defaultValue={supplier?.name ?? ""} /></Field>
    <Field><FieldLabel htmlFor={`${idPrefix}-tax`}>เลขผู้เสียภาษี</FieldLabel>
      <Input id={`${idPrefix}-tax`} name="tax_id" maxLength={30} defaultValue={supplier?.tax_id ?? ""} /></Field>
    <Field><FieldLabel htmlFor={`${idPrefix}-contact`}>ผู้ติดต่อ</FieldLabel>
      <Input id={`${idPrefix}-contact`} name="contact" maxLength={200} defaultValue={supplier?.contact ?? ""} /></Field>
    <Field><FieldLabel htmlFor={`${idPrefix}-phone`}>โทร</FieldLabel>
      <Input id={`${idPrefix}-phone`} name="phone" maxLength={50} defaultValue={supplier?.phone ?? ""} /></Field>
    <Field><FieldLabel htmlFor={`${idPrefix}-address`}>ที่อยู่</FieldLabel>
      <Input id={`${idPrefix}-address`} name="address" maxLength={500} defaultValue={supplier?.address ?? ""} /></Field>
  </div>;
}

export function AddSupplierForm() {
  return <ActionForm action={saveSupplier.bind(null, { id: null, version: null, requestId: randomUUID(), isActive: true })} label="เพิ่มผู้ขาย">
    <SupplierFields idPrefix="add-supplier" />
  </ActionForm>;
}

export function EditSupplierForm({ supplier }: { supplier: StockSupplier }) {
  const bind = (isActive: boolean) => saveSupplier.bind(null, { id: supplier.id, version: supplier.version, requestId: randomUUID(), isActive });
  const hidden = <>
    <input type="hidden" name="name" value={supplier.name} />
    <input type="hidden" name="tax_id" value={supplier.tax_id ?? ""} />
    <input type="hidden" name="contact" value={supplier.contact ?? ""} />
    <input type="hidden" name="phone" value={supplier.phone ?? ""} />
    <input type="hidden" name="address" value={supplier.address ?? ""} />
  </>;
  return <>
    <ActionForm action={bind(supplier.is_active)} label="บันทึกผู้ขาย"><SupplierFields supplier={supplier} idPrefix="edit-supplier" /></ActionForm>
    {supplier.is_active
      ? <details className="mt-4">
        <summary>ปิดใช้งานผู้ขาย</summary>
        <ActionForm destructive label="ยืนยันปิดใช้งาน" action={bind(false)}>
          {hidden}
          <p className={formHintClass}>ผู้ขายที่ปิดแล้วจะไม่ขึ้นในรายการเลือก เปิดใช้อีกครั้งได้จากหน้านี้</p>
          <label className={checkRowClass}><input type="checkbox" name="confirm_operation" required />ยืนยันปิดใช้งาน {supplier.name}</label>
        </ActionForm>
      </details>
      : <div className="mt-4"><ActionForm action={bind(true)} label="เปิดใช้อีกครั้ง" inline>{hidden}</ActionForm></div>}
  </>;
}
