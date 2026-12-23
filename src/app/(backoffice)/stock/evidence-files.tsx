"use client";

import { useId, useState, useTransition } from "react";
import { toast } from "sonner";
import { successMessage } from "@/lib/action-feedback";
import { noticeClass } from "@/components/notice";
import { Panel } from "@/components/panel";
import { primaryActionClass, secondaryActionClass, textActionClass } from "@/components/action-link-styles";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import type { ActionState } from "@/app/(backoffice)/walkin/action-form";
import type { BillFile } from "@/lib/stock/bills";
import { EVIDENCE_ACCEPT, EVIDENCE_RULE, isEvidenceFile, uploadEvidence } from "./upload-evidence";

const typeLabel: Record<string, string> = { "application/pdf": "PDF", "image/jpeg": "JPG", "image/png": "PNG", "image/webp": "WebP" };
const size = (bytes: number) => bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : bytes < 1024 ? "< 1 KB" : `${Math.round(bytes / 1024)} KB`;
const when = (value: string) => new Intl.DateTimeFormat("th-TH", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" }).format(new Date(value));

type Attach = (input: { id: string; path: string; requestId: string }) => Promise<ActionState>;
type Detach = (input: { id: string; fileId: string; reason: string; requestId: string }) => Promise<ActionState>;

/** Photos of a purchase bill or a project payment. `page` is the owner's own page: its /file route opens a photo, and both actions redirect to it or say they are `saved`. */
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
  const [inputKey, setInputKey] = useState(0);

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
        setFile(null); setInputKey(key => key + 1);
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

  return <Panel className="mt-4">
    <h2>{title}</h2>
    {files.length === 0 && <p className="text-sm text-muted-foreground">ยังไม่มีรูป · ไม่บังคับ แนบทีหลังได้</p>}
    <ul className="m-0 flex list-none flex-col gap-3 p-0">
      {files.map((item, index) => <li key={item.id} className="flex flex-col gap-2 text-sm">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span>รูปที่ {index + 1} · {typeLabel[item.mime] ?? item.mime} · {size(item.size_bytes)} · แนบเมื่อ {when(item.attached_at)} โดย {item.attached_by_name ?? "-"}</span>
          <a className={textActionClass} href={`${page}/file?path=${encodeURIComponent(item.path)}`} target="_blank" rel="noopener noreferrer">เปิดดู</a>
          {canDetach && detaching !== item.id && <button type="button" className={textActionClass} disabled={isPending} onClick={() => { setDetaching(item.id); setReason(""); setError(""); }}>เอาออก</button>}
        </div>
        {canDetach && detaching === item.id && <div className="flex flex-col gap-2 rounded-sm bg-accent p-3">
          <p className="m-0">เอาไฟล์นี้ออก? ไฟล์ยังเก็บไว้ในประวัติ</p>
          {isReasonRequired && <Field><FieldLabel htmlFor={`${id}-reason`}>เหตุผล *</FieldLabel>
            <Input id={`${id}-reason`} value={reason} maxLength={500} disabled={isPending} onChange={event => setReason(event.target.value)} /></Field>}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={primaryActionClass} disabled={isPending || (isReasonRequired && !reason.trim())} onClick={() => detach(item.id)}>{isPending ? "กำลังดำเนินการ…" : "ยืนยันเอาออก"}</button>
            <button type="button" className={secondaryActionClass} disabled={isPending} onClick={() => setDetaching(null)}>ยกเลิก</button>
          </div>
        </div>}
      </li>)}
    </ul>
    {canAttach && <div className="mt-4 flex min-w-0 flex-col gap-2">
      <Field><FieldLabel htmlFor={`${id}-file`}>เลือกไฟล์รูปหรือ PDF</FieldLabel>
        <Input key={inputKey} id={`${id}-file`} type="file" accept={EVIDENCE_ACCEPT} disabled={isPending}
          onChange={event => { setFile(event.target.files?.[0] ?? null); setError(""); }} /></Field>
      <small className="text-muted-foreground">JPG, PNG, WebP หรือ PDF ไม่เกิน 10 MB · ดูได้เฉพาะผู้มีสิทธิ์ดูต้นทุน</small>
      <div><button type="button" className={secondaryActionClass} onClick={attach} disabled={isPending || !file}>{isPending ? "กำลังอัปโหลด…" : "แนบไฟล์"}</button></div>
    </div>}
    {error && <p role="alert" className={`${noticeClass} mt-3`}>{error}</p>}
  </Panel>;
}
