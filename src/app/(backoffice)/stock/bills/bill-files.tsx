"use client";

import { useId, useState, useTransition } from "react";
import { createBrowserClient } from "@supabase/ssr";
import { supabaseConfig } from "@/lib/supabase/config";
import { noticeClass } from "@/components/notice";
import { Panel } from "@/components/panel";
import { primaryActionClass, secondaryActionClass, textActionClass } from "@/components/action-link-styles";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import type { BillFile } from "@/lib/stock/bills";
import { attachBillFile, detachBillFile } from "./actions";

const extensions: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const typeLabel: Record<string, string> = { "application/pdf": "PDF", "image/jpeg": "JPG", "image/png": "PNG", "image/webp": "WebP" };
const size = (bytes: number) => bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : bytes < 1024 ? "< 1 KB" : `${Math.round(bytes / 1024)} KB`;
const when = (value: string) => new Intl.DateTimeFormat("th-TH", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" }).format(new Date(value));

export function BillFiles({ billId, state, files, canAttach, canDetach }: {
  billId: string; state: "draft" | "confirmed" | "reversed"; files: BillFile[]; canAttach: boolean; canDetach: boolean;
}) {
  const id = useId();
  const [file, setFile] = useState<File | null>(null);
  const [detaching, setDetaching] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [isPending, startTransition] = useTransition();
  const [inputKey, setInputKey] = useState(0);

  function attach() {
    if (!file || !extensions[file.type] || file.size <= 0 || file.size > 10 * 1024 * 1024) { setError("เลือก PDF, JPG, PNG หรือ WebP ขนาดไม่เกิน 10 MB"); return; }
    setError("");
    startTransition(async () => {
      try {
        const config = supabaseConfig(); const client = createBrowserClient(config.url, config.key);
        const path = `${billId}/bill/${crypto.randomUUID()}.${extensions[file.type]}`;
        const uploaded = await client.storage.from("stock-evidence").upload(path, file, { upsert: false, contentType: file.type });
        if (uploaded.error) { setError("แนบไฟล์ไม่ได้ กรุณาตรวจสอบสิทธิ์และลองใหม่"); return; }
        setFile(null); setInputKey(key => key + 1);
        const result = await attachBillFile({ billId, path, requestId: crypto.randomUUID() }); // redirects on success
        if (result?.error) setError(result.error);
      } catch (cause) {
        if (cause && typeof cause === "object" && "digest" in cause) throw cause; // Next's redirect
        setError("แนบไฟล์ไม่ได้ กรุณาลองใหม่");
      }
    });
  }
  function detach(fileId: string) {
    setError("");
    startTransition(async () => {
      const result = await detachBillFile({ billId, fileId, reason, requestId: crypto.randomUUID() });
      if (result?.error) setError(result.error);
    });
  }

  return <Panel className="mt-4">
    <h2>รูปบิล</h2>
    {files.length === 0 && <p className="text-sm text-muted-foreground">ยังไม่มีรูปบิล · ไม่บังคับ แนบทีหลังได้</p>}
    <ul className="m-0 flex list-none flex-col gap-3 p-0">
      {files.map((item, index) => <li key={item.id} className="flex flex-col gap-2 text-sm">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span>รูปที่ {index + 1} · {typeLabel[item.mime] ?? item.mime} · {size(item.size_bytes)} · แนบเมื่อ {when(item.attached_at)} โดย {item.attached_by_name ?? "-"}</span>
          <a className={textActionClass} href={`/stock/bills/${billId}/file?path=${encodeURIComponent(item.path)}`} target="_blank" rel="noopener noreferrer">เปิดดู</a>
          {canDetach && detaching !== item.id && <button type="button" className={textActionClass} disabled={isPending} onClick={() => { setDetaching(item.id); setReason(""); setError(""); }}>เอาออก</button>}
        </div>
        {canDetach && detaching === item.id && <div className="flex flex-col gap-2 rounded-sm bg-accent p-3">
          <p className="m-0">เอาไฟล์นี้ออกจากบิล? ไฟล์ยังเก็บไว้ในประวัติ</p>
          {state === "confirmed" && <Field><FieldLabel htmlFor={`${id}-reason`}>เหตุผล *</FieldLabel>
            <Input id={`${id}-reason`} value={reason} maxLength={500} disabled={isPending} onChange={event => setReason(event.target.value)} /></Field>}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={primaryActionClass} disabled={isPending || (state === "confirmed" && !reason.trim())} onClick={() => detach(item.id)}>{isPending ? "กำลังดำเนินการ…" : "ยืนยันเอาออก"}</button>
            <button type="button" className={secondaryActionClass} disabled={isPending} onClick={() => setDetaching(null)}>ยกเลิก</button>
          </div>
        </div>}
      </li>)}
    </ul>
    {canAttach && <div className="mt-4 flex min-w-0 flex-col gap-2">
      <Field><FieldLabel htmlFor={`${id}-file`}>เลือกไฟล์รูปหรือ PDF</FieldLabel>
        <Input key={inputKey} id={`${id}-file`} type="file" accept="application/pdf,image/jpeg,image/png,image/webp" disabled={isPending}
          onChange={event => { setFile(event.target.files?.[0] ?? null); setError(""); }} /></Field>
      <small className="text-muted-foreground">JPG, PNG, WebP หรือ PDF ไม่เกิน 10 MB · ดูได้เฉพาะผู้มีสิทธิ์ดูต้นทุน</small>
      <div><button type="button" className={secondaryActionClass} onClick={attach} disabled={isPending || !file}>{isPending ? "กำลังอัปโหลด…" : "แนบไฟล์"}</button></div>
    </div>}
    {error && <p role="alert" className={`${noticeClass} mt-3`}>{error}</p>}
  </Panel>;
}
