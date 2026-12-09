import { useId } from "react";
import { formatMoney } from "@/lib/sales/money";
import { webStatuses, type DevelopmentWeb, type HouseModelWeb, type WebStatus } from "@/lib/sales/web-content";
import { ActionForm } from "@/app/(backoffice)/walkin/action-form";
import { checkRowClass } from "@/components/check-row";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { saveWebContent } from "./web-content-actions";
import { slugPattern } from "./web-content-fields";
import { SlugInput, WebImages } from "./web-images";

type Props = { target: { id: string; name: string }; requestId: string } & (
  { kind: "house_model"; content?: HouseModelWeb } | { kind: "development"; content?: DevelopmentWeb });

// "หน้าเว็บ" section (ADR 0078): its own form and version, so it never conflicts with the catalog form of the same item.
export function WebContentForm(props: Props) {
  const id = useId();
  const { target, content } = props;
  const status: WebStatus = content?.status ?? "draft";
  return <ActionForm action={saveWebContent.bind(null, { kind: props.kind, targetId: target.id, version: content?.version ?? null, requestId: props.requestId })}
    label="บันทึกหน้าเว็บ">
    <fieldset className="grid gap-2"><legend className="mb-2 text-sm font-medium">สถานะบนเว็บ</legend>
      {(Object.keys(webStatuses) as WebStatus[]).map(value => <label key={value} className={checkRowClass}>
        <input type="radio" name="status" value={value} required defaultChecked={status === value} />{webStatuses[value]}</label>)}
      <small className="text-sm text-muted-foreground">กดบันทึกแล้วขึ้นเว็บทันทีเมื่อเลือก “เผยแพร่” และรายการยังเปิดใช้งานอยู่ · “ซ่อน” เอาออกจากเว็บแต่เก็บข้อมูลไว้
        {props.kind === "house_model" && " · เผยแพร่ครั้งแรกแล้ว รหัสแบบบ้านจะแก้ไม่ได้"}</small>
    </fieldset>
    <div className="grid grid-cols-2 gap-4 max-[640px]:grid-cols-1">
      {props.kind === "development" && <Field><FieldLabel htmlFor={`${id}-slug`}>ลิงก์ (slug)</FieldLabel>
        <SlugInput id={`${id}-slug`} defaultValue={props.content?.slug ?? ""} isPublished={status === "published"} pattern={slugPattern} /></Field>}
      {props.kind === "house_model" && <Field><FieldLabel htmlFor={`${id}-price`}>ราคาเริ่มต้น (บาท)</FieldLabel>
        <Input id={`${id}-price`} name="starting_price" inputMode="decimal" maxLength={20} pattern="[0-9,]+(\.[0-9]{1,2})?" title="ตัวเลข ทศนิยมไม่เกิน 2 ตำแหน่ง"
          defaultValue={props.content?.starting_price_cents ? formatMoney(props.content.starting_price_cents).replaceAll(",", "") : ""} /></Field>}
      <Field className="col-span-full"><FieldLabel htmlFor={`${id}-tagline`}>คำโปรย</FieldLabel>
        <Input id={`${id}-tagline`} name="tagline" maxLength={200} defaultValue={content?.tagline} /></Field>
      <Field className="col-span-full"><FieldLabel htmlFor={`${id}-description`}>คำบรรยาย</FieldLabel>
        <Textarea id={`${id}-description`} name="description" maxLength={5000} rows={5} defaultValue={content?.description} /></Field>
      <Field className="col-span-full"><FieldLabel htmlFor={`${id}-highlights`}>จุดเด่น (บรรทัดละ 1 ข้อ ไม่เกิน 20 ข้อ)</FieldLabel>
        <Textarea id={`${id}-highlights`} name="highlights" rows={4} defaultValue={content?.highlights.join("\n")} /></Field>
      {props.kind === "development" && <>
        <Field className="col-span-full"><FieldLabel htmlFor={`${id}-map`}>ลิงก์แผนที่</FieldLabel>
          <Input id={`${id}-map`} name="map_url" type="url" maxLength={2000} pattern="https://\S+" title="ลิงก์ที่ขึ้นต้นด้วย https://" placeholder="https://maps.app.goo.gl/…"
            defaultValue={props.content?.map_url ?? ""} /></Field>
        <Field className="col-span-full"><FieldLabel htmlFor={`${id}-facilities`}>สิ่งอำนวยความสะดวก (บรรทัดละ 1 ข้อ ไม่เกิน 30 ข้อ)</FieldLabel>
          <Textarea id={`${id}-facilities`} name="facilities" rows={4} defaultValue={props.content?.facilities.join("\n")} /></Field>
      </>}
    </div>
    <WebImages folder={props.kind === "house_model" ? "house-models" : "developments"} targetId={target.id} itemName={target.name}
      kinds={props.kind === "house_model" ? ["hero", "gallery", "plan"] : ["hero", "gallery", "site_plan"]} initial={content?.images ?? []} />
  </ActionForm>;
}
