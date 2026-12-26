"use client";

import type { ComponentProps, ReactNode } from "react";
import Link from "next/link";
import { Lock } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { paperFields, type PaperField } from "@/lib/sales/contract-form";
import { cn } from "@/lib/utils";

/** The blue places are the only ones to fill; everything else is the printed paper. */
export const fill = "min-h-11 min-w-0 rounded-t-sm border-0 border-b-2 border-primary bg-primary-tint px-2 py-1 text-ink pointer-coarse:text-base! focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary";
/** Around a `NativeSelect` that is such a place: it stands in a line of words. */
export const paperSelect = "inline-block max-w-full align-middle";

/** A blue place for an amount in baht. Commas come along when an amount is pasted and are dropped. */
export function MoneyInput({ className, onChange, ...props }: Omit<ComponentProps<"input">, "onChange"> & { name: string; "aria-label": string; value: string; onChange: (value: string) => void }) {
  return <input className={cn(fill, "w-32 text-right tabular-nums", className)} inputMode="decimal" maxLength={20} onChange={event => onChange(event.target.value.replaceAll(",", ""))} {...props} />;
}

const dates: PaperField[] = ["birth_date", "contract_date"];
/** Thai vowel and tone marks sit on the letter before them and take no width. */
const widthOf = (text: string) => text.replace(/[ัิ-ฺ็-๎]/g, "").length;

const blank = "border-dashed border-warn-ink bg-warn-tint";
/** A blue place inside a sentence, as wide as what is typed. `isBlank` turns it amber: it still needs a value. */
function TextPlace({ size = 8, isBlank, className, ...props }: Omit<ComponentProps<"input">, "value"> & { value: string; isBlank?: boolean }) {
  return <input size={Math.max(size, widthOf(props.value) + 3)} className={cn(fill, "max-w-full align-middle [text-indent:0]", isBlank && blank, className)} {...props} />;
}
/** A blue place that grows with its lines. */
function LongPlace({ isBlank, className, ...props }: ComponentProps<"textarea"> & { isBlank?: boolean }) {
  return <textarea rows={1} className={cn(fill, "field-sizing-content w-full resize-y align-middle [text-indent:0]", isBlank && blank, className)} {...props} />;
}
/** What a place of a paper holds. A long one takes the width of the paper, or of its text when it sits inside a sentence. */
export type PlaceField = { label: string; max: number; kind?: "long" | "date" | "tel" | "numeric" | "decimal"; hint?: string; size?: number; className?: string };
/** A blue place of a paper; `at` is its row in a list. */
export function PaperPlace({ id, field, at, value, isBlank, isWrong, onChange }: { id: string; field: PlaceField; at?: number; value: string; isBlank: boolean; isWrong: boolean; onChange: (value: string) => void }) {
  const { label, max, kind, hint, size, className } = field, isNumber = kind === "numeric" || kind === "decimal";
  const shared = { id, "aria-label": at === undefined ? label : `${label} ${at + 1}`, "aria-invalid": isWrong || undefined, isBlank, maxLength: max, placeholder: hint, value };
  if (kind === "long") return <LongPlace {...shared} className={className} onChange={event => onChange(event.target.value)} />;
  return <TextPlace {...shared} type={kind === "date" ? "date" : "text"} inputMode={isNumber || kind === "tel" ? kind : undefined} size={size ?? (isNumber ? 1 : 16)}
    className={cn(isNumber && "text-center", className)} onChange={event => onChange(event.target.value)} />;
}
/** Goes to a place on the paper by its id. */
export function goToPlace(id: string) {
  const place = document.getElementById(id);
  place?.scrollIntoView({ block: "center" });
  place?.focus({ preventScroll: true });
}

/** A place of the sale contract. */
export function PaperInput({ id, field, value, today, isBlank, onChange }: { id: string; field: PaperField; value: string; today: string; isBlank: boolean; onChange: (value: string) => void }) {
  const { label, size, isOptional } = paperFields[field];
  return <TextPlace id={id} aria-label={label} className="font-bold" type={dates.includes(field) ? "date" : "text"} max={field === "birth_date" ? today : undefined} size={size} isBlank={isBlank}
    inputMode={field === "id_card_no" || field === "missed_count" ? "numeric" : field === "land_area" ? "decimal" : field === "phone" ? "tel" : undefined} maxLength={field === "id_card_no" ? 17 : 200}
    placeholder={field === "id_card_no" ? "13 หลัก" : isOptional ? "เว้นว่างได้" : undefined} value={value} onChange={event => onChange(event.target.value)} />;
}

/** A word that can be pressed. A span, not a button element, so a long value wraps with the sentence it is in. */
function Word({ id, label, className, ...props }: ComponentProps<"span"> & { id: string; label: string }) {
  const isDash = props.children === "-" || props.children === "—"; // nothing kept yet: wide enough to press
  return <span role="button" tabIndex={0} title={label} data-go={id}
    onKeyDown={event => { if (event.key !== "Enter" && event.key !== " ") return; event.preventDefault(); event.currentTarget.click(); }}
    className={cn("cursor-pointer rounded-xs outline-offset-2 transition-colors focus-visible:outline-2 focus-visible:outline-primary data-hit:bg-success-tint data-hit:outline-2 data-hit:outline-success-tint motion-reduce:transition-none", isDash && "inline-block min-w-11 text-center", className)} {...props} />;
}

/** A value kept somewhere else: pressing it opens the form that keeps it. A blank one is amber like a blank place to type, unless it may stay blank. `!` because the paper's own stylesheet is outside the layers. */
export function PaperLink({ id, label, isOptional, onGo, children }: { id: string; label: string; isOptional?: boolean; onGo: (link: HTMLElement) => void; children: ReactNode }) {
  return <Word id={id} label={label} onClick={event => onGo(event.currentTarget)}
    className={cn("text-primary hover:bg-primary-tint not-has-[b,span]:border-b not-has-[b,span]:border-primary [&_:is(b,span:not(:empty))]:border-solid! [&_:is(b,span:not(:empty))]:border-primary! [&_span:empty]:h-7 [&_span:empty]:rounded-t-sm [&_span:empty]:align-middle",
      isOptional ? "[&_span:empty]:border-solid! [&_span:empty]:border-primary! [&_span:empty]:bg-primary-tint" : "[&_span:empty]:border-dashed! [&_span:empty]:border-warn-ink! [&_span:empty]:bg-warn-tint")}>{children}</Word>;
}

/** Why a value cannot be changed here and who can change it, with the page that does when this person may open it. */
export type Shut = { why: string; page?: { href: string; label: string } };
/** A value this person cannot change here: pressing it says why. It keeps the dotted line it prints with. */
export function PaperShut({ id, label, shut, children }: { id: string; label: string; shut: Shut; children: ReactNode }) {
  return <Popover>
    <PopoverTrigger asChild><Word id={id} label={`${label} แก้ที่นี่ไม่ได้ กดดูเหตุผล`} className="hover:bg-muted not-has-[b,span]:border-b not-has-[b,span]:border-dotted not-has-[b,span]:border-foreground">{children}</Word></PopoverTrigger>
    <PopoverContent align="start" collisionPadding={8} aria-label="แก้ที่นี่ไม่ได้" className="grid justify-items-start gap-2">
      <strong className="flex items-center gap-2"><Lock size={16} className="text-warn-ink" aria-hidden="true" />แก้ที่นี่ไม่ได้</strong>
      <p className="m-0">{shut.why}</p>
      {shut.page && <Link className={buttonVariants({ variant: "outline", size: "auto" })} href={shut.page.href} prefetch={false}>{shut.page.label}</Link>}
    </PopoverContent>
  </Popover>;
}
