"use client";

import { useEffect, useId, useState, useTransition } from "react";
import { Maximize2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { successMessage } from "@/lib/action-feedback";
import { noticeClass } from "@/components/notice";
import { Button, buttonVariants } from "@/components/ui/button";
import { primaryActionClass, secondaryActionClass, textActionClass } from "@/components/action-link-styles";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import type { ActionState } from "@/app/(backoffice)/walkin/action-form";
import type { BillFile } from "@/lib/stock/bills";
import { FilePicker } from "./file-picker";
import { EVIDENCE_RULE, isEvidenceFile, uploadEvidence } from "./upload-evidence";

const typeLabel: Record<string, string> = { "application/pdf": "PDF", "image/jpeg": "JPG", "image/png": "PNG", "image/webp": "WebP" };
const size = (bytes: number) => bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : bytes < 1024 ? "< 1 KB" : `${Math.round(bytes / 1024)} KB`;
const when = (value: string) => new Intl.DateTimeFormat("th-TH", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" }).format(new Date(value));

type Attach = (input: { id: string; path: string; requestId: string }) => Promise<ActionState>;
type Detach = (input: { id: string; fileId: string; reason: string; requestId: string }) => Promise<ActionState>;

/** Photos of a purchase bill or a project payment. `page` is the owner's own page: its /file route opens a photo, and both actions redirect to it or say they are `saved`. The chosen photo or PDF shows in place; the frame around it is the caller's. */
export function EvidenceFiles({ title, page, ownerId, folder, isReasonRequired, files, canAttach, canDetach, attachFile, detachFile }: {
  title: string; page: string; ownerId: string; folder: "bill" | "payment"; isReasonRequired: boolean; files: BillFile[]; canAttach: boolean; canDetach: boolean;
  attachFile: Attach; detachFile: Detach;
}) {
  const id = useId();
  const [file, setFile] = useState<File | null>(null);
  const [detaching, setDetaching] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [isPending, startTransition] = useTransition();
  const [shownId, setShownId] = useState<string | null>(null);
  const [localUrl, setLocalUrl] = useState("");
  useEffect(() => () => { if (localUrl) URL.revokeObjectURL(localUrl); }, [localUrl]);

  const fileUrl = (item: BillFile) => `${page}/file?path=${encodeURIComponent(item.path)}`;
  const shown = files.find(item => item.id === shownId) ?? files.at(-1);
  // A file picked but not attached yet comes first, so a wrong photo is seen before it is saved.
  const preview = file && localUrl ? { url: localUrl, mime: file.type, name: `${file.name} (ยังไม่ได้แนบ)` }
    : shown && { url: fileUrl(shown), mime: shown.mime, name: `${title} รูปที่ ${files.indexOf(shown) + 1}` };

  const isDetaching = shown && detaching === shown.id;

  function pick(next: File | null) {
    setFile(next); setError("");
    setLocalUrl(next && isEvidenceFile(next) ? URL.createObjectURL(next) : "");
  }

  // A redirecting action never gets here on success.
  function report(result: ActionState) {
    if (result?.error) setError(result.error);
    else if (result?.saved) { setDetaching(null); toast.success(successMessage(result.saved)); }
  }
  function attach() {
    if (!file || !isEvidenceFile(file)) { setError(EVIDENCE_RULE); return; }
    setError("");
    startTransition(async () => {
      try {
        const path = await uploadEvidence(ownerId, folder, file);
        if (!path) { setError("แนบไฟล์ไม่ได้ กรุณาตรวจสอบสิทธิ์และลองใหม่"); return; }
        pick(null); setShownId(null);
        const result = await attachFile({ id: ownerId, path, requestId: crypto.randomUUID() });
        report(result);
      } catch (cause) {
        if (cause && typeof cause === "object" && "digest" in cause) throw cause; // Next's redirect
        setError("แนบไฟล์ไม่ได้ กรุณาลองใหม่");
      }
    });
  }
  function detach(fileId: string) {
    setError("");
    startTransition(async () => {
      const result = await detachFile({ id: ownerId, fileId, reason, requestId: crypto.randomUUID() });
      report(result);
    });
  }

  return <section>
    <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
      <h3 className="m-0 text-md font-semibold">{title}</h3>
      {files.length > 1 && <div role="group" aria-label="เลือกรูปที่จะดู" className="flex flex-wrap gap-x-3">
        {files.map((item, index) => <button key={item.id} type="button" aria-pressed={!file && shown === item} className={`${textActionClass} aria-pressed:font-bold aria-pressed:no-underline`}
          onClick={() => { setShownId(item.id); setDetaching(null); pick(null); }}>รูปที่ {index + 1}</button>)}
      </div>}
    </div>
    <div className="mb-3 grid h-[clamp(11rem,calc(100dvh-24rem),28rem)] place-items-center overflow-hidden rounded-sm border bg-muted">
      {!preview ? <p className="m-0 text-sm text-muted-foreground">ยังไม่มีรูป</p>
        : preview.mime === "application/pdf" ? <iframe key={preview.url} src={preview.url} title={preview.name} className="size-full border-0" />
        // eslint-disable-next-line @next/next/no-img-element -- private file behind the user's own session, or a local blob
        : <img src={preview.url} alt={preview.name} className="size-full min-h-0 object-contain" />}
    </div>
    {shown && !file && <div className="flex items-start justify-between gap-3 text-sm">
      <span>รูปที่ {files.indexOf(shown) + 1} <span className="block text-xs text-foreground/75">{typeLabel[shown.mime] ?? shown.mime} {size(shown.size_bytes)} แนบเมื่อ {when(shown.attached_at)} โดย {shown.attached_by_name ?? "-"}</span></span>
      <span className="flex shrink-0 gap-2">
        <a className={buttonVariants({ variant: "outline", size: "icon" })} href={fileUrl(shown)} target="_blank" rel="noopener noreferrer" aria-label="เปิดเต็มจอ" title="เปิดเต็มจอ"><Maximize2 aria-hidden="true" /></a>
        {canDetach && <Button type="button" variant="outline" size="icon" className="text-destructive" aria-label="เอารูปออก" title="เอารูปออก" aria-expanded={Boolean(isDetaching)} disabled={isPending}
          onClick={() => { setDetaching(isDetaching ? null : shown.id); setReason(""); setError(""); }}><Trash2 aria-hidden="true" /></Button>}
      </span>
    </div>}
    {canDetach && isDetaching && !file && <div className="mt-3 flex flex-col gap-2 rounded-sm bg-accent p-3 text-sm">
      <p className="m-0">เอารูปนี้ออก? ไฟล์ยังเก็บไว้ในประวัติ</p>
      {isReasonRequired && <Field><FieldLabel htmlFor={`${id}-reason`}>เหตุผล *</FieldLabel>
        <Input id={`${id}-reason`} value={reason} maxLength={500} disabled={isPending} onChange={event => setReason(event.target.value)} /></Field>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={primaryActionClass} disabled={isPending || (isReasonRequired && !reason.trim())} onClick={() => detach(shown.id)}>{isPending ? "กำลังดำเนินการ…" : "ยืนยันเอาออก"}</button>
        <button type="button" className={secondaryActionClass} disabled={isPending} onClick={() => setDetaching(null)}>ไม่เอาออก</button>
      </div>
    </div>}
    {canAttach && <div className="mt-3 grid justify-items-start gap-2">
      <FilePicker name={`${title} ที่จะแนบ`} label={files.length > 0 ? "แนบไฟล์เพิ่ม" : "แนบไฟล์"} file={file} onPick={pick} disabled={isPending} />
      {file && <button type="button" className={primaryActionClass} onClick={attach} disabled={isPending}>{isPending ? "กำลังอัปโหลด…" : "แนบไฟล์นี้"}</button>}
      <small className="text-foreground/75">JPG, PNG, WebP หรือ PDF ไม่เกิน 10 MB ดูได้เฉพาะผู้มีสิทธิ์ดูต้นทุน</small>
    </div>}
    {error && <p role="alert" className={`${noticeClass} mt-3`}>{error}</p>}
  </section>;
}
