"use client";

import type { ReactNode } from "react";
import { paperFields, type PaperField } from "@/lib/sales/contract-form";
import { cn } from "@/lib/utils";
import { fill } from "./receive-paper";

const dates: PaperField[] = ["birth_date", "contract_date"];
/** Thai vowel and tone marks sit on the letter before them and take no width. */
const widthOf = (text: string) => text.replace(/[ัิ-ฺ็-๎]/g, "").length;

/** A blue place on the paper. A blank one turns amber, because it would print as a line to fill in by hand. */
export function PaperInput({ id, field, value, today, isBlank, onChange }: { id: string; field: PaperField; value: string; today: string; isBlank: boolean; onChange: (value: string) => void }) {
  const { label, size, isOptional } = paperFields[field];
  return <input id={id} aria-label={label} type={dates.includes(field) ? "date" : "text"} max={field === "birth_date" ? today : undefined} size={Math.max(size, widthOf(value) + 3)}
    inputMode={field === "id_card_no" || field === "missed_count" ? "numeric" : field === "land_area" ? "decimal" : field === "phone" ? "tel" : undefined} maxLength={field === "id_card_no" ? 17 : 200}
    placeholder={field === "id_card_no" ? "13 หลัก" : isOptional ? "เว้นว่างได้" : undefined} value={value} onChange={event => onChange(event.target.value)}
    className={cn(fill, "max-w-full align-middle font-bold [text-indent:0]", isBlank && "border-dashed border-warn-ink bg-warn-tint")} />;
}

/** A value kept somewhere else. A span, not a button element, so a long value wraps with the sentence it is in. */
export function PaperLink({ id, label, onGo, children }: { id: string; label: string; onGo: (link: HTMLElement) => void; children: ReactNode }) {
  return <span role="button" tabIndex={0} title={label} data-go={id} onClick={event => onGo(event.currentTarget)}
    onKeyDown={event => { if (event.key !== "Enter" && event.key !== " ") return; event.preventDefault(); onGo(event.currentTarget); }}
    className="cursor-pointer rounded-xs text-primary outline-offset-2 transition-colors hover:bg-primary-tint focus-visible:outline-2 focus-visible:outline-primary data-hit:bg-success-tint data-hit:outline-2 data-hit:outline-success-tint motion-reduce:transition-none [&_b]:border-solid [&_b]:border-primary [&_span]:border-solid [&_span]:border-primary">
    {children}</span>;
}
