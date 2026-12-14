import { useId } from "react";
import { randomUUID } from "node:crypto";
import { addressPartLabels, locationKeys, type SalesBootstrap } from "@/lib/sales/models";
import { formatMoney } from "@/lib/sales/money";
import { ActionForm } from "@/app/(backoffice)/walkin/action-form";
import { saveDevelopment } from "../../actions";
import { checkRowClass } from "@/components/check-row";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

export function DevelopmentForm({ development }: { development?: SalesBootstrap["developments"][number] }) {
  const id = useId();
  return <ActionForm action={saveDevelopment.bind(null, { id: development?.id ?? null, version: development?.version ?? null, requestId: randomUUID() })}
    label={development ? "บันทึกโครงการ" : "เพิ่มโครงการ"}>
    <div className="grid gap-4">
      <Field><FieldLabel htmlFor={`${id}-name`}>ชื่อโครงการ</FieldLabel><Input id={`${id}-name`} name="name" required maxLength={200} defaultValue={development?.name} /></Field>
      <Field><FieldLabel htmlFor={`${id}-address`}>ที่ตั้งโครงการ</FieldLabel><Textarea id={`${id}-address`} className="min-h-[100px]" name="address" maxLength={2000} defaultValue={development?.address} /></Field>
    </div>
    <div className="grid grid-cols-2 gap-4 max-[640px]:grid-cols-1">
      {locationKeys.map(key => <Field key={key}><FieldLabel htmlFor={`${id}-location_${key}`}>{addressPartLabels[key]}</FieldLabel>
        <Input id={`${id}-location_${key}`} name={`location_${key}`} maxLength={200} defaultValue={development?.location?.[key]} /></Field>)}
      <Field><FieldLabel htmlFor={`${id}-land_price`}>ที่ดินเพิ่ม-ลด ตารางวาละ (บาท)</FieldLabel><Input id={`${id}-land_price`} name="land_price_per_wah" inputMode="decimal"
        defaultValue={development?.land_price_per_wah_cents != null ? formatMoney(development.land_price_per_wah_cents).replaceAll(",", "") : ""} /></Field>
    </div>
    <p className="text-sm text-muted-foreground">ที่ตั้งและราคาต่อตารางวาพิมพ์ในสัญญาจองและสัญญาจะซื้อจะขาย</p>
    <label className={checkRowClass}><input type="checkbox" name="is_active" defaultChecked={development?.is_active ?? true} />เปิดใช้งาน</label>
  </ActionForm>;
}
