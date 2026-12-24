"use client";

import { Paperclip, X } from "lucide-react";
import { secondaryActionClass } from "@/components/action-link-styles";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { EVIDENCE_ACCEPT } from "./upload-evidence";

/** A native file input inside its label, so the label is the button. `name` says what the file is; the chosen file's name and a way to drop it follow. */
export function FilePicker({ name, label = "เลือกไฟล์", file, onPick, disabled, className }: {
  name: string; label?: string; file: File | null; onPick: (file: File | null) => void; disabled?: boolean; className?: string;
}) {
  return <div className="grid min-w-0 gap-1">
    <label className={cn(secondaryActionClass, "gap-2 px-4 has-disabled:cursor-wait has-disabled:opacity-60 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-primary", className)}>
      <Paperclip className="size-4 shrink-0" aria-hidden="true" />{file ? "เปลี่ยนไฟล์" : label}
      {/* Cleared after each pick, so the same file can be chosen again. */}
      <input type="file" aria-label={name} className="sr-only" accept={EVIDENCE_ACCEPT} disabled={disabled} onChange={event => { const next = event.target.files?.[0]; event.target.value = ""; if (next) onPick(next); }} />
    </label>
    {file && <span className="flex min-w-0 items-center gap-1 text-sm font-normal"><span className="min-w-0 truncate">{file.name}</span>
      <Button type="button" variant="ghost" size="icon-sm" aria-label="ไม่ใช้ไฟล์นี้" title="ไม่ใช้ไฟล์นี้" disabled={disabled} onClick={() => onPick(null)}><X aria-hidden="true" /></Button></span>}
  </div>;
}
