import { useId } from "react";
import { randomUUID } from "node:crypto";
import { ActionForm } from "@/app/(backoffice)/walkin/action-form";
import type { CaseTab } from "@/lib/sales/case-progress";
import { houseBriefFields } from "@/lib/sales/house-brief";
import type { SalesCase } from "@/lib/sales/models";
import type { Task } from "@/lib/sales/tasks";
import { saveHouseBrief } from "../house-brief-actions";
import { factsClass } from "@/components/facts";
import { HouseBriefEditor } from "./house-brief-editor";
import { HouseModelSelect } from "./house-model-select";
import { panelClass } from "@/components/panel";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

const fieldGroups = ([
  { label: "ตัวบ้าน", keys: ["model", "usable_area", "stories", "roof"] },
  { label: "จำนวนห้อง", keys: ["bedrooms", "living_rooms", "bathrooms", "kitchens"] },
  { label: "งบและความต้องการเพิ่มเติม", keys: ["budget", "payment_method", "layout"] },
] as const).map(({ label, keys }) => ({
  label,
  fields: keys.map(key => houseBriefFields.find(field => field.key === key)!),
}));

const fields = fieldGroups.flatMap(group => group.fields);

export function HouseBriefPanel({ sale, task, tab }: { sale: SalesCase; task?: Task; tab: CaseTab }) {
  const id = useId();
  if (sale.brand !== "BAAN_KUNAPAP" || !sale.can_finance) return null;
  const brief = sale.house_brief ?? {};
  const canEdit = sale.permissions["financial.prepare"] && sale.status !== "cancelled";
  const filledFields = fields.filter(({ key }) => brief[key]);
  const options = sale.house_model_options ?? [];
  const linked = options.find(model => model.id === sale.house_model_id);
  const summary = filledFields.length > 0 || linked
    ? <dl className={cn(factsClass, "m-0 grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] min-[641px]:grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] [&_dd]:whitespace-pre-wrap")}>{linked && <div><dt>อิงแบบ</dt><dd>{linked.code} · {linked.name}{linked.is_active ? "" : " (ปิดใช้งาน)"}</dd></div>}{filledFields.map(({ key, label }) =>
      <div key={key} className={key === "layout" ? "col-span-full" : undefined}><dt>{label}</dt><dd>{brief[key]}</dd></div>)}</dl>
    : <p className="text-sm text-muted-foreground">ยังไม่ได้ระบุความต้องการบ้าน</p>;

  return <section className={cn(panelClass, "grid gap-3 [&_h2]:m-0")} aria-labelledby="house-brief">
    {canEdit ? <HouseBriefEditor key={`${sale.id}:${sale.version}`}
      label={filledFields.length > 0 || linked ? "แก้ไขความต้องการ" : "เพิ่มความต้องการ"} summary={summary}>
      <ActionForm action={saveHouseBrief.bind(null, {
        id: sale.id, version: sale.version, requestId: randomUUID(), task: task?.name, row: task?.row, tab,
      })} label="บันทึกความต้องการบ้าน">
        {fieldGroups.map(({ label, fields }) => <fieldset key={label} className="m-0 min-w-0 border-0 p-0 [&+&]:mt-6 [&_legend]:mb-2 [&_legend]:p-0 [&_legend]:font-bold">
          <legend>{label}</legend>
          <div className="grid grid-cols-2 gap-4 max-[640px]:grid-cols-1">
            {label === "ตัวบ้าน" && <HouseModelSelect id={id} options={options} linked={sale.house_model_id ?? null} />}
            {fields.map(field =>
            <Field key={field.key} className={field.key === "layout" ? "col-span-full" : undefined}>
              <FieldLabel htmlFor={`${id}-${field.key}`}>{field.key === "model" ? "แบบบ้าน (ที่พิมพ์ในใบเสนอราคา)" : field.label}</FieldLabel>
              {field.key === "payment_method" ? <NativeSelect id={`${id}-${field.key}`} name={field.key} defaultValue={brief[field.key] ?? ""}>
                <option value="">ยังไม่ระบุ</option><option>เงินสด</option><option>สินเชื่อธนาคาร</option>
              </NativeSelect> : field.key === "layout" ? <Textarea id={`${id}-${field.key}`} className="min-h-[100px]" name={field.key} defaultValue={brief[field.key] ?? ""} maxLength={1000} />
                : <Input id={`${id}-${field.key}`} name={field.key} defaultValue={brief[field.key] ?? ""}
                inputMode={"mode" in field ? field.mode : undefined}
                maxLength={"mode" in field && field.mode === "numeric" ? 3 : 200} aria-describedby={field.key === "model" ? `${id}-model-help` : undefined} />}
              {field.key === "model" && <small id={`${id}-model-help`} className="text-sm text-muted-foreground">เช่น C101 ปรับห้องครัว</small>}
            </Field>)}</div>
        </fieldset>)}
      </ActionForm>
    </HouseBriefEditor> : <><h2 id="house-brief">ความต้องการบ้าน</h2>{summary}</>}
  </section>;
}
