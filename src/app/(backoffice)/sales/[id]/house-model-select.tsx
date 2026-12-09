"use client";

import { useRef, useState } from "react";
import { houseBriefFields, fillFromModel, modelFillKeys, type ModelFillKey, type ModelFillValues } from "@/lib/sales/house-brief";
import type { HouseModelOption } from "@/lib/sales/models";
import { Field, FieldLabel } from "@/components/ui/field";
import { NativeSelect } from "@/components/ui/native-select";

const labelOf = (key: ModelFillKey) => houseBriefFields.find(field => field.key === key)!.label;
const names = (keys: ModelFillKey[]) => keys.map(labelOf).join(", ");

// ADR 0082: picks the model a BKP case is based on and fills the still-empty brief inputs of the same form (by name) before saving.
export function HouseModelSelect({ id, options, linked }: { id: string; options: HouseModelOption[]; linked: string | null }) {
  const formFilled = useRef<Partial<ModelFillValues>>({});
  const [status, setStatus] = useState("");
  const hasActive = options.some(model => model.is_active);
  return <Field className="col-span-full">
    <FieldLabel htmlFor={`${id}-house-model`}>อิงแบบบ้าน</FieldLabel>
    <NativeSelect id={`${id}-house-model`} name="house_model" defaultValue={linked ?? ""} aria-describedby={`${id}-house-model-help`}
      onChange={event => {
        const form = event.currentTarget.form!;
        const input = (key: ModelFillKey) => form.elements.namedItem(key) as HTMLInputElement;
        const model = options.find(option => option.id === event.currentTarget.value) ?? null;
        const result = fillFromModel(model, Object.fromEntries(modelFillKeys.map(key => [key, input(key).value])) as ModelFillValues, formFilled.current);
        for (const key of result.filled) input(key).value = result.values[key];
        formFilled.current = result.formFilled;
        setStatus(result.filled.length + result.kept.length === 0 ? "" : [result.filled.length > 0 && `เติมให้แล้ว: ${names(result.filled)}`,
          result.kept.length > 0 && `ไม่แทนช่องที่กรอกไว้: ${names(result.kept)}`].filter(Boolean).join(" · "));
      }}>
      <option value="">ยังไม่ระบุ / ไม่อิงแบบ</option>
      {options.map(model => <option key={model.id} value={model.id}>{model.code} · {model.name}{model.is_active ? "" : " (ปิดใช้งาน)"}</option>)}
    </NativeSelect>
    <small id={`${id}-house-model-help`} className="text-sm text-muted-foreground">{hasActive
      ? "เลือกแบบที่ใช้เป็นต้นแบบ ปรับแก้ได้ก็เลือกได้ · ระบบจะเติมเฉพาะช่องที่ยังว่าง"
      : "ยังไม่มีแบบบ้านของบ้านคุณภาพที่เปิดใช้งาน · ให้ผู้ดูแลแค็ตตาล็อกเพิ่มที่ ตั้งค่า → แค็ตตาล็อก → แท็บ “แบบบ้าน”"}</small>
    <small role="status" className="text-sm">{status}</small>
  </Field>;
}
