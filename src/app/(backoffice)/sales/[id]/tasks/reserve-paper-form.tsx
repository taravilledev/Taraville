"use client";

import { useRef, useState, type ComponentProps } from "react";
import { checkRowClass } from "@/components/check-row";
import { formatMoney } from "@/lib/sales/money";
import { BookingContractPaper, type BookingPayload } from "../../documents/[id]/booking-contract-paper";
import { contractGaps, type ContractIssuer, type CustomerSnapshot } from "../../documents/[id]/contract-parts";
import type { PanelSource } from "../../documents/[id]/paper-word";
import { ContractRedo } from "./contract-redo";
import { MissingPlaces } from "./paper-frame";
import { PaperForm, type Stop } from "./paper-form";
import { usePaperPanels, type Panel } from "./use-paper-panels";

type Props = { action: ComponentProps<typeof PaperForm>["action"]; caseId: string; booking: BookingPayload; needs: "summary" | null; customer: CustomerSnapshot; issuer: ContractIssuer; date: string; isReserved: boolean; panels: Partial<Record<PanelSource, Panel>> };
const redoTitle = "ต้องทำสรุปการจองใหม่ก่อนทำสัญญาจอง";
const ticks = [["has_id_card", "ได้รับสำเนาบัตรประชาชนแล้ว"], ["has_house_registration", "ได้รับสำเนาทะเบียนบ้านแล้ว"], ["confirmed", "ตรวจแปลง ราคา และยอดจองแล้ว"]] as const;

/** The reservation contract, read on the paper before it gets its number. Nothing is typed: every word opens the form that keeps it. */
export function ReservePaperForm({ action, caseId, booking, needs, customer, issuer, date, isReserved, panels }: Props) {
  const paper = useRef<HTMLDivElement>(null);
  const { open, press, word, source, dialog } = usePaperPanels({ paper, panels, next: needs ? redoTitle : undefined, redone: { sales_save_booking_summary: "ทำสรุปการจองใหม่แล้ว" } });
  const [copies, setCopies] = useState<string[]>([]);
  const [checked, setChecked] = useState("");
  // A change to the contract takes the last tick away; the paper copies the customer handed over are still here.
  const shown = JSON.stringify([booking, customer, issuer]);
  const isOn = (name: string) => name === "confirmed" ? checked === shown : copies.includes(name);
  const missing = ticks.find(([name]) => !isOn(name));
  const hasAmount = !!booking.booking_cents && booking.booking_cents !== "0";
  const stop: Stop | null = needs ? { why: redoTitle, onGo: () => press("summary.booking") } : !hasAmount ? { why: "ยังไม่มียอดจองในสรุปการจอง กดที่ข้อ 3.1 เพื่อใส่", onGo: () => press("summary.booking") }
    : missing ? { why: "ติ๊กให้ครบ 3 ข้อก่อนทำสัญญาจอง", field: missing[0], isTick: true } : null;
  return <div className="grid gap-4">
    {needs && <ContractRedo needs={needs} title={redoTitle} caseId={caseId} shut={panels.summary?.shut} onOpen={(_name, target, link) => open("summary", target, link)} />}
    <PaperForm action={action} label="ทำสัญญาจอง" stop={stop} paperRef={paper} title={`เงินจอง ${formatMoney(booking.booking_cents ?? "0")} บาท`}
      note={`กดแล้วระบบออกเลขและ${isReserved ? "ใช้แทนสัญญาจองฉบับเดิม" : "กันแปลงนี้ให้พร้อมกัน"} ออกแล้วแก้ไม่ได้`}
      sources={[source("ข้อมูลลูกค้า", "customer", "full_name"), source("ยอดเงิน วันนัด ของแถม", "summary", "booking"), source("ราคาและแบบบ้าน", "sale", "list_price"), source("แปลงที่จอง", "unit", "unit"),
        source("โฉนด บ้านเลขที่ เนื้อที่", "plot", "deed_no"), source("โครงการและราคาที่ดิน", "project", "name"), source("บริษัทผู้รับจอง", "company", "legal_name")]}
      side={<>
        <section className="grid gap-1"><p className="m-0 text-muted-foreground">แปลง {booking.plot} ราคาสุทธิ {formatMoney(booking.total_cents)} บาท</p>
          {ticks.map(([name, label]) => <label key={name} className={checkRowClass}><input type="checkbox" name={name} checked={isOn(name)}
            onChange={event => name === "confirmed" ? setChecked(event.target.checked ? shown : "") : setCopies(event.target.checked ? [...copies, name] : copies.filter(item => item !== name))} />{label}</label>)}
          <p className="m-0 text-sm text-muted-foreground">เก็บสำเนาเอกสารลูกค้าไว้ที่บริษัท ไม่ต้องอัปโหลด</p></section>
        <MissingPlaces places={contractGaps({ customer, issuer, property: booking.property, documentDate: date }).map(place => ({ ...place, onGo: () => press(place.id) }))} note="ถ้าไม่กรอก จะพิมพ์เป็นเส้นให้เขียนเอง" />
      </>}
      paper={<BookingContractPaper booking={booking} customer={customer} issuer={issuer} number={null} documentDate={date} word={word} />} />
    {dialog}
  </div>;
}
