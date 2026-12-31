"use client";

import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Plus } from "lucide-react";
import type { ActionState } from "@/app/(backoffice)/walkin/action-form";
import { Button } from "@/components/ui/button";
import { RemoveButton } from "@/components/ui/icon-button";
import { billingNoteInput, billingNoteProblems, billingNoteTotal, blankItem, formatBillingNoteSequence, itemCents, maxItems, paymentContactMax, startBillingNote,
  type BillingNoteDraft, type BillingNoteItemDraft } from "@/lib/sales/billing-note";
import type { IssuerIdentity } from "@/lib/sales/financial-models";
import { formatMoney } from "@/lib/sales/money";
import type { PaperCustomer } from "@/lib/sales/paper-customer";
import { cn } from "@/lib/utils";
import type { BillingNoteState } from "../../billing-note-actions";
import { BillingNotePaper, type BillingNoteEdit, type NoteItemPlace, type NotePlace } from "../../documents/[id]/billing-note-paper";
import type { PanelSource } from "../../documents/[id]/paper-word";
import { goToPlace, MoneyInput, PaperPlace, type PlaceField } from "./contract-places";
import { PaperForm, type Stop } from "./paper-form";
import { MissingPlaces } from "./paper-frame";
import { Tick, useSure } from "./sure-tick";
import { usePaperPanels, type Panel } from "./use-paper-panels";

const places: Record<NotePlace, PlaceField> = {
  sequence: { label: "เลขที่ใบวางบิล", max: 4, kind: "numeric", size: 4 }, category: { label: "ประเภทงาน", max: 100, hint: "เว้นว่างได้" },
  instalment_from: { label: "งวดเริ่ม", max: 2, kind: "numeric", size: 2 }, instalment_to: { label: "งวดสุดท้าย", max: 2, kind: "numeric", size: 2 },
  payment_condition: { label: "เงื่อนไขการชำระเงิน", max: 300, className: "w-full" },
  seller_name: { label: "ชื่อผู้ขาย", max: 200, hint: "เว้นว่างได้" }, seller_phone: { label: "เบอร์โทรผู้ขาย", max: 40, kind: "tel", hint: "เว้นว่างได้" },
  payment_contact: { label: "ผู้ติดต่อเรื่องการชำระเงิน", max: paymentContactMax, hint: "ชื่อและเบอร์โทร เว้นว่างได้", className: "mt-2 w-full" },
};
const itemPlaces: Record<Exclude<NoteItemPlace, "amount">, PlaceField> = {
  title: { label: "รายการที่", max: 200, hint: "ชื่อรายการ", size: 1, className: "w-full" }, detail: { label: "รายละเอียดรายการที่", max: 1000, kind: "long", hint: "รายละเอียด เว้นว่างได้" },
  remark: { label: "หมายเหตุรายการที่", max: 200, hint: "เว้นว่างได้", size: 1, className: "w-full" },
};

/** Issuing a billing note: the note itself, filled in on the paper that prints. */
export function BillingNoteForm({ action, issuer, customer, year, next: suggested, date, billerName, panels }: {
  action: (state: ActionState, data: FormData) => Promise<BillingNoteState>;
  issuer?: IssuerIdentity | null; customer: PaperCustomer; year: string; next: number | null; date: string; billerName: string; panels: Partial<Record<PanelSource, Panel>>;
}) {
  const paper = useRef<HTMLDivElement>(null);
  const { word, source, dialog } = usePaperPanels({ paper, panels });
  const [start] = useState(() => startBillingNote(suggested, customer.salesperson, issuer?.payment_contact));
  const [typed, setDraft] = useState<BillingNoteDraft>(start);
  // Until one is typed for this note, the contact follows the company setting, also when that is changed from this page.
  const [contact, setContact] = useState<string | null>(null);
  const draft = { ...typed, payment_contact: contact ?? issuer?.payment_contact ?? "" };
  const [next, setNext] = useState(suggested);
  const [taken, setTaken] = useState<{ sequence: string; next?: number } | null>(null);
  const sure = useSure(draft, customer, issuer);
  const problems = billingNoteProblems(draft), blanks = new Set(problems.map(place => place.id)), total = billingNoteTotal(draft.items);
  const stop: Stop | null = problems[0] ? { why: `ตรวจช่อง “${problems[0].label}” บนใบวางบิล`, onGo: () => goToPlace(problems[0].id) }
    : sure.stop && { ...sure.stop, why: "ติ๊กว่าตรวจแล้วก่อนออกใบวางบิล" };
  const input = billingNoteInput(draft, year);

  async function issue(state: ActionState, data: FormData) {
    const result = await action(state, data);
    setTaken(result.next ? { sequence: draft.sequence, next: result.next } : null);
    if (result.next) setNext(result.next);
    return result;
  }
  const typeItem = (at: number, name: NoteItemPlace, value: string) => setDraft(current => ({ ...current, items: current.items.map((item, index) => index === at ? { ...item, [name]: value } : item) }));
  /** A row that was added or removed is on the paper before the focus moves. */
  function reshape(items: BillingNoteItemDraft[], goTo: string) { flushSync(() => setDraft({ ...draft, items })); goToPlace(goTo); }
  function takeNumber(sequence: number) {
    flushSync(() => setDraft({ ...draft, sequence: formatBillingNoteSequence(sequence) }));
    goToPlace("note-sequence");
  }
  const place = (name: NotePlace) => <PaperPlace id={`note-${name}`} field={places[name]} value={draft[name]} isBlank={blanks.has(`note-${name}`)} isWrong={blanks.has(`note-${name}`)}
    onChange={value => name === "payment_contact" ? setContact(value) : setDraft({ ...draft, [name]: value })} />;
  const edit: BillingNoteEdit = {
    place,
    itemPlace: (name, at) => {
      const id = `note-${name}-${at}`, isBlank = blanks.has(id), value = draft.items[at][name];
      return name === "amount" ? <MoneyInput id={id} name={id} aria-label={`จำนวนเงินรายการที่ ${at + 1} (บาท)`} aria-invalid={isBlank || undefined} value={value} onChange={amount => typeItem(at, name, amount)}
        className={cn("w-full", isBlank && "border-dashed border-warn-ink bg-warn-tint")} />
        : <PaperPlace id={id} field={itemPlaces[name]} at={at} value={value} isBlank={isBlank} isWrong={isBlank} onChange={typed => typeItem(at, name, typed)} />;
    },
    remove: at => draft.items.length > 1 && <RemoveButton label={`ลบรายการที่ ${at + 1}`} onClick={() => reshape(draft.items.filter((_, index) => index !== at), `note-title-${Math.max(0, at - 1)}`)} />,
    add: draft.items.length < maxItems ? <Button type="button" variant="outline" size="auto" className="justify-self-start" onClick={() => reshape([...draft.items, blankItem], `note-title-${draft.items.length}`)}><Plus aria-hidden="true" />เพิ่มรายการ</Button>
      : <p className="text-sm text-muted-foreground">ใส่ได้ไม่เกิน {maxItems} รายการต่อใบ</p>,
  };
  const isTaken = taken !== null && taken.sequence === draft.sequence;
  return <>
    <PaperForm action={issue} label="ยืนยันออกใบวางบิล" title={`วางบิล ${formatMoney(total)} บาท`} note="ออกแล้วแก้ไม่ได้ ถ้าผิดให้ยกเลิกแล้วออกใบใหม่ด้วยเลขใหม่" stop={stop} paperRef={paper}
      isDirty={contact !== null || JSON.stringify(typed) !== JSON.stringify(start)} isErrorOver={taken !== null && !isTaken}
      remedy={isTaken && taken.next ? <Button type="button" variant="outline" size="auto" onClick={() => taken.next && takeNumber(taken.next)}>ใช้เลข {formatBillingNoteSequence(taken.next)} แทน</Button> : undefined}
      sources={[{ name: "เลขที่ รายการ จำนวนเงิน เงื่อนไข ผู้ติดต่อ" }, source("ข้อมูลลูกค้า", "customer", "full_name"), source("บริษัท", "company", "legal_name"), source("บัญชีรับเงิน", "accounts", "bank")]}
      side={<>
        <input type="hidden" name="billing_note" value={input ? JSON.stringify(input) : ""} />
        <p className="m-0" role="note">{next === null ? "ใส่เลขต่อจากใบล่าสุดที่บริษัทออกไว้ ใบต่อไประบบจะเสนอเลขให้เอง" : `เลขต่อไปในระบบคือ ${formatBillingNoteSequence(next)} ถ้าใบที่ทำมือใช้เลขนี้ไปแล้ว ให้แก้เป็นเลขถัดไป`}</p>
        <MissingPlaces places={problems.map(({ id, label }) => ({ id, label, onGo: () => goToPlace(id) }))} note="ต้องกรอกให้ครบก่อนออกใบวางบิล" />
        <Tick {...sure.tick}>ตรวจเลขที่ รายการ และยอดเงินแล้ว</Tick>
      </>}
      paper={<BillingNotePaper isPreview word={word} issuer={issuer} customer={customer} date={date} totalCents={total} billerName={billerName} edit={edit}
        number={<>INV{year}-{place("sequence")}</>}
        note={{ ...draft, instalment_from: null, instalment_to: null, items: draft.items.map(item => ({ ...item, amount_cents: itemCents(item.amount) ?? "0" })) }} />} />
    {dialog}
  </>;
}
