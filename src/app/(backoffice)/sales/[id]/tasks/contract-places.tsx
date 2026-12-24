"use client";

import type { ComponentProps, ReactNode } from "react";
import Link from "next/link";
import { Lock } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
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

/** A word that can be pressed. A span, not a button element, so a long value wraps with the sentence it is in. */
function Word({ id, label, className, ...props }: ComponentProps<"span"> & { id: string; label: string }) {
  return <span role="button" tabIndex={0} title={label} data-go={id}
    onKeyDown={event => { if (event.key !== "Enter" && event.key !== " ") return; event.preventDefault(); event.currentTarget.click(); }}
    className={cn("cursor-pointer rounded-xs outline-offset-2 transition-colors focus-visible:outline-2 focus-visible:outline-primary data-hit:bg-success-tint data-hit:outline-2 data-hit:outline-success-tint motion-reduce:transition-none", className)} {...props} />;
}

/** A value kept somewhere else: pressing it opens the form that keeps it. A blank one is amber like a blank place to type, unless it may stay blank. `!` because the paper's own stylesheet is outside the layers. */
export function PaperLink({ id, label, isOptional, onGo, children }: { id: string; label: string; isOptional?: boolean; onGo: (link: HTMLElement) => void; children: ReactNode }) {
  return <Word id={id} label={label} onClick={event => onGo(event.currentTarget)}
    className={cn("text-primary hover:bg-primary-tint [&_b]:border-solid! [&_b]:border-primary! [&_span:empty]:h-7 [&_span:empty]:rounded-t-sm [&_span:empty]:align-middle",
      isOptional ? "[&_span:empty]:border-solid! [&_span:empty]:border-primary! [&_span:empty]:bg-primary-tint" : "[&_span:empty]:border-dashed! [&_span:empty]:border-warn-ink! [&_span:empty]:bg-warn-tint")}>{children}</Word>;
}

/** Why a value cannot be changed here and who can change it, with the page that does when this person may open it. */
export type Shut = { why: string; page?: { href: string; label: string } };
/** A value this person cannot change here: pressing it says why. It keeps the dotted line it prints with. */
export function PaperShut({ id, label, shut, children }: { id: string; label: string; shut: Shut; children: ReactNode }) {
  return <Popover>
    <PopoverTrigger asChild><Word id={id} label={`${label} แก้ที่นี่ไม่ได้ กดดูเหตุผล`} className="hover:bg-muted">{children}</Word></PopoverTrigger>
    <PopoverContent align="start" collisionPadding={8} aria-label="แก้ที่นี่ไม่ได้" className="grid justify-items-start gap-2">
      <strong className="flex items-center gap-2"><Lock size={16} className="text-warn-ink" aria-hidden="true" />แก้ที่นี่ไม่ได้</strong>
      <p className="m-0">{shut.why}</p>
      {shut.page && <Link className={buttonVariants({ variant: "outline", size: "auto" })} href={shut.page.href} prefetch={false}>{shut.page.label}</Link>}
    </PopoverContent>
  </Popover>;
}
