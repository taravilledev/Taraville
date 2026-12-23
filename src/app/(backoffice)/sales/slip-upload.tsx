"use client";

import { useEffect, useId, useState } from "react";
import { noticeClass } from "@/components/notice";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { evidenceTypes, uploadEvidence } from "./evidence-upload";

/** One proof file that uploads as soon as it is chosen. The parent keeps the stored path and must not submit while `isPending`. */
export function SlipUpload({ caseId, title, isRequired, path, isPending, onChange, category = "payment", hint = "PDF หรือรูปภาพ ไม่เกิน 10 MB" }: {
  category?: "payment" | "agreement"; hint?: string; caseId: string; title: string; isRequired: boolean; path: string; isPending: boolean; onChange: (path: string, isPending: boolean) => void;
}) {
  const id = useId();
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState("");
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  function clear() { setFile(null); setPreview(""); setError(""); onChange("", false); }
  async function choose(next: File) {
    setFile(next); setError(""); setPreview(next.type.startsWith("image/") ? URL.createObjectURL(next) : ""); onChange("", true);
    const result = await uploadEvidence(next, caseId, category);
    if ("error" in result) { clear(); setError(result.error); } else onChange(result.path, false);
  }
  return <section aria-label={title} className={cn("mx-auto mb-4 flex w-full max-w-[247mm] flex-wrap items-center gap-x-4 gap-y-3 rounded-md border border-dashed border-line-strong bg-background p-4",
    isRequired && !path && "border-warn-line bg-warn-tint", path && "border-solid border-success-ink")}>
    <input type="hidden" name="proof_path" value={path} />
    {/* eslint-disable-next-line @next/next/no-img-element -- a local preview of the chosen file, never fetched */}
    {preview && <img src={preview} alt="ตัวอย่างหลักฐานที่แนบ" className="h-20 w-16 rounded-sm border border-line-strong object-cover" />}
    <div className="min-w-0 flex-1 basis-56"><strong>{title}</strong>
      <p role="status" className={cn("m-0 text-sm [overflow-wrap:anywhere]", path ? "text-success-ink" : "text-muted-foreground")}>
        {isPending ? `กำลังอัปโหลด ${file?.name}…` : path ? `✓ แนบแล้ว ${file?.name}` : hint}</p>
      {error && <p role="alert" className={cn(noticeClass, "mt-2")}>{error}</p>}
    </div>
    {path && <button type="button" className={buttonVariants({ variant: "outline", size: "auto" })} onClick={clear}>เอาไฟล์ออก</button>}
    <label htmlFor={`${id}-file`} className={cn(buttonVariants({ variant: "outline", size: "auto" }), "cursor-pointer has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-primary", isPending && "pointer-events-none opacity-60")}>
      {path ? "เปลี่ยนไฟล์" : "เลือกไฟล์"}
      <input id={`${id}-file`} type="file" className="sr-only" accept={Object.keys(evidenceTypes).join(",")} disabled={isPending}
        onChange={event => { const next = event.target.files?.[0]; event.target.value = ""; if (next) void choose(next); }} />
    </label>
  </section>;
}
