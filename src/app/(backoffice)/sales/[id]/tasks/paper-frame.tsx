"use client";

import { useId, type ReactNode } from "react";
import { Pencil } from "lucide-react";
import { secondaryActionClass } from "@/components/action-link-styles";
import { formErrorClass } from "@/components/form-feedback";
import { Button } from "@/components/ui/button";
import type { Fix } from "@/lib/errors/error-map";
import { cn } from "@/lib/utils";

/**
 * A document filled in on its own paper, with what it still needs beside it; under 1024px that goes below the paper. None of it prints (ADR 0096).
 * With `isForm` the paper is only there to look at and the fields are beside it: the side is wider, and comes first on a narrow screen.
 */
export function PaperFrame({ label, paper, isForm, children }: { label: string; paper: ReactNode; isForm?: boolean; children: ReactNode }) {
  return <div className={cn("grid items-start gap-4 print:hidden", isForm ? "min-[1024px]:grid-cols-[minmax(0,1fr)_clamp(19rem,32vw,27rem)]" : "min-[1024px]:grid-cols-[minmax(0,1fr)_19rem]")}>
    <div className="grid min-w-0 gap-4">{paper}</div>
    <aside aria-label={label} className={cn("flex min-w-0 flex-col rounded-lg border bg-card min-[1024px]:sticky min-[1024px]:top-4 min-[1024px]:max-h-[calc(100dvh-2rem)]", isForm && "max-[1023px]:order-first")}>{children}</aside>
  </div>;
}

/** The part of the side that scrolls when it is taller than the screen; `PaperFinish` goes after it. */
export function PaperSide({ children }: { children: ReactNode }) {
  return <div className="grid min-h-0 gap-4 p-4 min-[1024px]:overflow-y-auto">{children}</div>;
}

/** Every blank place on the paper; pressing one goes to it. */
export function MissingPlaces({ places, note }: { places: { id: string; label: string; onGo: () => void }[]; note: string }) {
  return <section className="grid gap-2"><strong className={places.length ? undefined : "text-success-ink"}>{places.length ? `ยังว่าง ${places.length} ช่อง` : "✓ กรอกครบแล้ว"}</strong>
    {places.length > 0 && <><p className="m-0 text-sm text-muted-foreground">{note}</p>
      <div className="flex flex-wrap gap-2">{places.map(({ id, label, onGo }) => <button key={id} type="button" onClick={onGo}
        className="min-h-(--tap-min) cursor-pointer rounded-t-sm border-0 border-b-2 border-dashed border-warn-ink bg-warn-tint px-3 text-start text-foreground">{label}</button>)}</div></>}
  </section>;
}

/** Where a group of values comes from: typed on this paper, changed in a form that opens over it, or shut with the reason. */
export type ValueSource = { name: string; onEdit?: (button: HTMLElement) => void; why?: string };
export function ValueSources({ sources }: { sources: ValueSource[] }) {
  return <section className="grid gap-1"><strong>ค่าบนกระดาษมาจาก</strong>
    <ul className="m-0 list-none p-0">{sources.map(({ name, onEdit, why }) => <li key={name} className="flex min-h-(--tap-min) items-center justify-between gap-3 border-b py-1 last:border-b-0">
      <span className="min-w-0">{name}{why && <small className="block text-sm text-muted-foreground">{why}</small>}</span>
      {onEdit ? <Button type="button" variant="outline" size="sm" aria-label={`แก้${name}`} onClick={event => onEdit(event.currentTarget)}><Pencil aria-hidden="true" />แก้</Button>
        : !why && <span className="shrink-0 text-sm text-muted-foreground">กรอกบนกระดาษ</span>}</li>)}</ul>
  </section>;
}

/** What each kind of place on this paper does when it is pressed. */
export function PaperHint({ sources }: { sources: ValueSource[] }) {
  const isTyped = sources.some(source => !source.onEdit && !source.why), isLinked = sources.some(source => source.onEdit), isShut = sources.some(source => source.why);
  return <p className="m-0 text-muted-foreground">
    {isTyped ? <>กรอกช่อง<span className="mx-1.5 border-b-2 border-primary bg-primary-tint px-2 text-foreground">สีฟ้า</span>ได้เลย</> : "ไม่ต้องกรอกอะไร"}
    {isLinked && <> ถ้าจะแก้<span className="mx-1.5 border-b border-primary text-primary">ค่าที่ขีดเส้นใต้</span>ให้กดค่านั้น แล้วแก้ในแผงที่เปิดขึ้น</>}
    {isShut && <> ส่วน<span className="mx-1.5 border-b border-dotted border-foreground text-foreground">ค่าที่ขีดเส้นประ</span>แก้ที่นี่ไม่ได้ กดดูเหตุผลได้</>}</p>;
}

const tones = { stop: "text-warn-ink", wait: "text-muted-foreground", ready: "text-success-ink" };
/** The end of the side: why it cannot go on, and the one main button. It stays in sight while the rest of the side scrolls. */
export function PaperFinish({ title, note, tone, error, fix, children }: { title?: string; note: string; tone: keyof typeof tones; error: string; fix?: Fix; children: ReactNode }) {
  const id = useId();
  return <section className="grid shrink-0 gap-3 border-t p-4">
    <div>{title && <strong className="text-md">{title}</strong>}<p id={id} role="status" className={cn("m-0", tones[tone])}>{note}</p></div>
    {error && <p className={formErrorClass} role="alert">{error}</p>}
    {error && fix && <a className={secondaryActionClass} href={fix.href}>{fix.label}</a>}
    <div role="group" aria-describedby={id} className="grid gap-2">{children}</div>
  </section>;
}
