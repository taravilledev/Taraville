"use client";

import { useId, useMemo, useState } from "react";
import { createBrowserClient } from "@supabase/ssr";
import { supabaseConfig } from "@/lib/supabase/config";
import { webImageKinds, type WebImage, type WebImageKind } from "@/lib/sales/web-content";
import { noticeClass } from "@/components/notice";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { ArrowUp } from "lucide-react";
import { IconButton, RemoveButton } from "@/components/ui/icon-button";

const extensions: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

// Uploads to the public website-media bucket (ADR 0078 §7) and posts the list as JSON in `images`; sales_save_web_content re-checks every path.
export function WebImages({ folder, targetId, kinds, itemName, initial }: {
  folder: "house-models" | "developments"; targetId: string; kinds: WebImageKind[]; itemName: string; initial: WebImage[];
}) {
  const id = useId();
  const [images, setImages] = useState(initial);
  const [error, setError] = useState(""); const [isPending, setPending] = useState(false);
  const bucket = useMemo(() => { const config = supabaseConfig(); return createBrowserClient(config.url, config.key).storage.from("website-media"); }, []);
  const update = (index: number, patch: Partial<WebImage>) => setImages(list => list.map((item, at) => at === index ? { ...item, ...patch } : item));

  async function upload(files: FileList | null) {
    const picked = [...(files ?? [])];
    if (!picked.length) return;
    if (picked.some(file => !extensions[file.type] || file.size <= 0 || file.size > 5 * 1024 * 1024)) { setError("เลือกรูป JPG, PNG หรือ WebP ขนาดไม่เกิน 5 MB"); return; }
    if (images.length + picked.length > 40) { setError("รูปได้ไม่เกิน 40 รูปต่อรายการ"); return; }
    setPending(true); setError("");
    const added: WebImage[] = [];
    try {
      for (const file of picked) {
        const path = `${folder}/${targetId}/${crypto.randomUUID()}.${extensions[file.type]}`;
        const result = await bucket.upload(path, file, { upsert: false, contentType: file.type });
        if (result.error) { setError("อัปโหลดรูปไม่ได้ กรุณาตรวจสอบสิทธิ์จัดการเว็บไซต์และลองใหม่"); break; }
        const hasHero = images.some(item => item.kind === "hero") || added.some(item => item.kind === "hero");
        added.push({ path, kind: hasHero ? "gallery" : "hero", caption: "", alt: "", floor: null });
      }
    } catch { setError("อัปโหลดรูปไม่ได้ กรุณาลองใหม่"); } finally {
      setImages(list => [...list, ...added]); setPending(false);
    }
  }

  return <fieldset className="grid gap-3">
    <legend className="mb-2 text-sm font-medium">รูปภาพ</legend>
    <input type="hidden" name="images" value={JSON.stringify(images)} />
    {images.map((image, index) => <div key={image.path} className="grid grid-cols-[96px_minmax(0,1fr)] gap-3 rounded-sm bg-accent p-3 max-[640px]:grid-cols-1">
      {/* eslint-disable-next-line @next/next/no-img-element -- user upload on the Supabase host, which differs per environment */}
      <img src={bucket.getPublicUrl(image.path).data.publicUrl} alt="" className="aspect-square w-24 rounded-sm object-cover" />
      <div className="grid grid-cols-2 gap-3 max-[640px]:grid-cols-1">
        <Field><FieldLabel htmlFor={`${id}-${index}-kind`}>ประเภท</FieldLabel>
          <NativeSelect id={`${id}-${index}-kind`} value={image.kind} onChange={event => update(index, { kind: event.target.value as WebImageKind })}>
            {kinds.map(kind => <option key={kind} value={kind}>{webImageKinds[kind]}</option>)}
          </NativeSelect></Field>
        {image.kind === "plan" ? <Field><FieldLabel htmlFor={`${id}-${index}-floor`}>ชั้น</FieldLabel>
          <Input id={`${id}-${index}-floor`} type="number" min={1} max={99} step={1} value={image.floor ?? ""}
            onChange={event => update(index, { floor: event.target.value ? Number(event.target.value) : null })} /></Field> : <span />}
        <Field><FieldLabel htmlFor={`${id}-${index}-caption`}>คำบรรยายใต้รูป</FieldLabel>
          <Input id={`${id}-${index}-caption`} maxLength={200} value={image.caption} onChange={event => update(index, { caption: event.target.value })} /></Field>
        <Field><FieldLabel htmlFor={`${id}-${index}-alt`}>คำอธิบายรูป (alt)</FieldLabel>
          <Input id={`${id}-${index}-alt`} maxLength={300} value={image.alt} placeholder={`${itemName} ${image.caption}`.trim()}
            onChange={event => update(index, { alt: event.target.value })} aria-describedby={`${id}-alt-help`} /></Field>
        <div className="col-span-full flex flex-wrap gap-2">
          {index > 0 && <IconButton label={`เลื่อนรูปที่ ${index + 1} ขึ้น`} onClick={() => setImages(list => [...list.slice(0, index - 1), list[index], list[index - 1], ...list.slice(index + 1)])}><ArrowUp aria-hidden="true" /></IconButton>}
          <RemoveButton label={`เอารูปที่ ${index + 1} ออก`} onClick={() => setImages(list => list.filter((_, at) => at !== index))} />
        </div>
      </div>
    </div>)}
    <small id={`${id}-alt-help`} className="text-sm text-muted-foreground">เว้นคำอธิบายรูปว่างได้ ระบบจะใช้ชื่อรายการตามด้วยคำบรรยายใต้รูป · รูปที่เอาออกยังเปิดจากลิงก์เดิมได้ ไม่ถูกลบจากระบบ</small>
    <Field><FieldLabel htmlFor={`${id}-file`}>เพิ่มรูป (JPG / PNG / WebP ไม่เกิน 5 MB ต่อรูป)</FieldLabel>
      <Input id={`${id}-file`} type="file" multiple accept="image/jpeg,image/png,image/webp" disabled={isPending}
        onChange={event => { void upload(event.target.files); event.target.value = ""; }} /></Field>
    {isPending && <p role="status" className="text-sm text-muted-foreground">กำลังอัปโหลด… รอให้เสร็จก่อนกดบันทึก</p>}
    {error && <p role="alert" className={noticeClass}>{error}</p>}
  </fieldset>;
}

// Warns before a published Development's slug changes, since the old link stops working (ADR 0078 §8).
export function SlugInput({ id, defaultValue, isPublished, pattern }: { id: string; defaultValue: string; isPublished: boolean; pattern: string }) {
  const [value, setValue] = useState(defaultValue);
  const changed = isPublished && defaultValue !== "" && value.trim().toLowerCase() !== defaultValue;
  return <>
    <Input id={id} name="slug" required maxLength={80} pattern={pattern} value={value} onChange={event => setValue(event.target.value)}
      title="ตัวอักษรอังกฤษพิมพ์เล็ก ตัวเลข และ - คั่นคำ เช่น taraville-ratchaphruek" aria-describedby={`${id}-help`} />
    <small id={`${id}-help`} className={changed ? noticeClass : "text-sm text-muted-foreground"} role={changed ? "alert" : undefined}>
      {changed ? `หน้านี้เผยแพร่อยู่ ถ้าเปลี่ยนลิงก์ ลิงก์เดิม /${defaultValue} ที่ลูกค้าเคยได้รับจะเปิดไม่ได้` : "ลิงก์บนเว็บ ตัวอักษรอังกฤษพิมพ์เล็ก ตัวเลข และ - คั่นคำ"}
    </small>
  </>;
}
