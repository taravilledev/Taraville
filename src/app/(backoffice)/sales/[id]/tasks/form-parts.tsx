"use client";

import { useId, useState, type ComponentProps, type ReactNode } from "react";
import { choiceClass } from "@/app/(backoffice)/costs/sub-type-picker";
import { noticeClass } from "@/components/notice";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { Adjustment } from "@/lib/sales/adjustment-draft";
import { cn } from "@/lib/utils";
import { AdjustmentPaper, type PaperHead } from "../../documents/[id]/adjustment-paper";
import { SlipUpload } from "../../slip-upload";
import type { Stop } from "./paper-form";

// The fields beside a paper (`PaperForm` without `sources`). Each keeps its value in the page, so the paper shows it as it is typed.

type Common = { name: string; label: string; hint?: ReactNode; value: string; onChange: (value: string) => void };
export function LongField({ name, label, hint, value, onChange, maxLength }: Common & { maxLength: number }) {
  const id = useId();
  return <Field><FieldLabel htmlFor={id}>{label}</FieldLabel>
    <Textarea id={id} name={name} maxLength={maxLength} value={value} aria-describedby={hint ? `${id}-hint` : undefined} onChange={event => onChange(event.target.value)} />
    {hint && <FieldDescription id={`${id}-hint`}>{hint}</FieldDescription>}
  </Field>;
}
/** An amount in baht. Commas come along when an amount is pasted and are dropped. */
export function MoneyField({ name, label, hint, value, onChange }: Common) {
  const id = useId();
  return <Field><FieldLabel htmlFor={id}>{label}</FieldLabel>
    <Input id={id} name={name} inputMode="decimal" maxLength={20} className="text-right tabular-nums" value={value} aria-describedby={hint ? `${id}-hint` : undefined} onChange={event => onChange(event.target.value.replaceAll(",", ""))} />
    {hint && <FieldDescription id={`${id}-hint`}>{hint}</FieldDescription>}
  </Field>;
}

/** One question with its answers side by side; a long list wraps. */
export function Choices<Value extends string>({ name, legend, options, value, onChange }: { name: string; legend: string; options: readonly (readonly [Value, string])[]; value: Value; onChange: (value: Value) => void }) {
  const id = useId();
  return <div role="radiogroup" aria-labelledby={id} className="grid gap-2"><span id={id} className="font-semibold">{legend}</span>
    <div className="flex flex-wrap gap-2">{options.map(([key, label]) => <label key={key} className={cn(choiceClass, "flex min-h-(--tap-min) flex-1 basis-28 items-center justify-center rounded-sm px-3 py-1 text-center")}>
      <input type="radio" className="sr-only" name={name} value={key} checked={value === key} onChange={() => onChange(key)} />{label}</label>)}</div>
  </div>;
}

export function Tick({ children, ...props }: Omit<ComponentProps<"input">, "type">) {
  return <label className="flex min-h-(--tap-min) items-start gap-2 py-1"><input type="checkbox" className="mt-1 size-4 shrink-0 accent-primary" {...props} /><span>{children}</span></label>;
}
/** What saving will do. */
export const Effect = ({ children }: { children: ReactNode }) => <p className={cn(noticeClass, "m-0")} role="note">{children}</p>;

/** The one file a page needs: its field, and why the page waits while it is not there. */
export function useProof({ missing, ...upload }: { caseId: string; category: "payment" | "agreement"; title: string; missing: string }) {
  const id = useId();
  const [proof, setProof] = useState({ path: "", isPending: false });
  const stop: Stop | null = proof.isPending ? { why: "รอให้อัปโหลดไฟล์เสร็จก่อน", isTick: true }
    : proof.path ? null : { why: missing, onGo: () => document.getElementById(id)?.querySelector<HTMLElement>("input[type=file]")?.focus() };
  return { stop, path: proof.path, field: <div id={id} className="[&>section]:mb-0"><SlipUpload {...upload} isRequired {...proof} onChange={(path, isPending) => setProof({ path, isPending })} /></div> };
}

/** The agreement as it will be issued. Someone who cannot see the money, or a company not set up yet, leaves nothing to draw it from. */
export function DraftAdjustment({ head, adjustment: { reason, agreement_text, ...amounts } }: { head: PaperHead | null; adjustment: Adjustment }) {
  if (!head) return <p className={cn(noticeClass, "m-0")} role="note">ไม่มีตัวอย่างเอกสารให้ดู เพราะบัญชีนี้ดูการเงินไม่ได้ หรือยังไม่ได้ตั้งค่าบริษัทผู้ออกเอกสาร</p>;
  return <AdjustmentPaper {...head} isPreview adjustment={{ reason: reason.trim() || "(เหตุผล)", agreement_text: agreement_text.trim() || "(รายละเอียดข้อตกลง)", ...amounts }} />;
}
