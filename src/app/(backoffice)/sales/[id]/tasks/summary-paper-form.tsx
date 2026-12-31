"use client";

import { useRef, useState, type ComponentProps } from "react";
import { readTerms, termFields, type BookingTerms } from "@/lib/sales/booking-terms";
import type { CustomerSnapshot } from "../../documents/[id]/contract-parts";
import type { SummaryFacts } from "../../documents/[id]/booking-draft";
import { BookingSummaryPaper, type SummaryPayload } from "../../documents/[id]/booking-summary-paper";
import type { PanelSource } from "../../documents/[id]/paper-word";
import { NativeSelect } from "@/components/ui/native-select";
import { formatMoney } from "@/lib/sales/money";
import { cn } from "@/lib/utils";
import { fill, MoneyInput, paperSelect } from "./contract-places";
import { ItemBoxes } from "./item-boxes";
import { PaperForm, type Stop } from "./paper-form";
import { usePaperPanels, type Panel } from "./use-paper-panels";

type Props = { action: ComponentProps<typeof PaperForm>["action"]; facts: SummaryFacts; last: SummaryPayload | null; customer: CustomerSnapshot; date: string; isReserved: boolean; panels: Partial<Record<PanelSource, Panel>> };
const baht = (cents: string | null | undefined) => cents && cents !== "0" ? formatMoney(cents).replaceAll(",", "") : "";
const amounts = { mortgage: "ยอดยื่นกู้ (บาท)", booking: "ยอดจอง (บาท)", contract: "ยอดวันทำสัญญา (บาท)", down: "ยอดดาวน์รวม (บาท)" };
const dates = { booking_date: "วันนัดจอง", contract_date: "วันนัดทำสัญญา", down_date: "วันนัดดาวน์งวดแรก" };

/** The booking summary, typed on the paper that prints. A new one starts from what the last one agreed. */
export function SummaryPaperForm({ action, facts, last, customer, date, isReserved, panels }: Props) {
  const paper = useRef<HTMLDivElement>(null);
  const { press, word, source, dialog } = usePaperPanels({ paper, panels });
  const [terms, setTerms] = useState<BookingTerms>(() => ({ ...Object.fromEntries(termFields.map(key => [key, last?.[key as keyof SummaryPayload] ?? ""])) as BookingTerms,
    mortgage: baht(last?.mortgage_cents), booking: baht(last?.booking_cents), contract: baht(last?.contract_cents), down: baht(last?.down_cents), down_count: last?.down_count?.toString() ?? "" }));
  const type = (key: keyof BookingTerms) => (value: string) => setTerms(current => ({ ...current, [key]: value }));
  const { cents, count, problem, balanceCents } = readTerms(terms, facts.total_cents);
  const stop: Stop | null = !customer.full_name.trim() ? { why: "ยังไม่มีชื่อลูกค้า กดที่ชื่อบนกระดาษเพื่อใส่", onGo: () => press("customer.full_name") }
    : facts.total_cents === "0" ? { why: "ยังไม่มีราคาขาย กดที่ราคาบนกระดาษเพื่อใส่", onGo: () => press("sale.list_price") } : problem;

  const money = (key: keyof typeof amounts) => <MoneyInput name={key} aria-label={amounts[key]} value={terms[key]} onChange={type(key)} />;
  const day = (key: keyof typeof dates) => <input type="date" name={key} aria-label={dates[key]} className={cn(fill, "w-40 max-w-full")} value={terms[key]} onChange={event => type(key)(event.target.value)} />;
  return <>
    <PaperForm action={action} label="บันทึกสรุปการจอง" stop={stop} paperRef={paper} side={null}
      title={`คงเหลือวันโอน ${formatMoney(balanceCents)} บาท`} note={isReserved ? "บันทึกใหม่แล้วต้องทำสัญญาจองใหม่" : "ยังไม่กันแปลงจนกว่าจะทำสัญญาจอง"}
      sources={[{ name: "ยอดเงิน วันนัด เงื่อนไข ของแถม" }, source("ข้อมูลลูกค้า", "customer", "full_name"), source("ราคาและแบบบ้าน", "sale", "list_price"),
        source("แปลงที่จอง", "unit", "unit"), source("ข้อมูลแปลง", "plot", "house_model"), source("โครงการ", "project", "name")]}
      paper={<BookingSummaryPaper customer={customer} number={null} documentDate={date} word={word}
        summary={{ ...facts, booking_cents: cents.booking, contract_cents: cents.contract, down_cents: cents.down, down_count: count, balance_cents: balanceCents, conditions: "", freebies: "" }}
        edit={{ booking: money("booking"), contract: money("contract"), down: money("down"), booking_date: day("booking_date"), contract_date: day("contract_date"), down_date: day("down_date"),
          mortgage: terms.payment_method === "loan" ? money("mortgage") : "-",
          payment_method: <NativeSelect name="payment_method" aria-label="วิธีชำระ" wrapperClassName={paperSelect} className={`${fill} pr-9`} value={terms.payment_method} onChange={event => type("payment_method")(event.target.value)}>
            <option value="" disabled>เลือกวิธีชำระ</option><option value="cash">เงินสด</option><option value="loan">กู้ธนาคาร</option></NativeSelect>,
          down_count: <input name="down_count" aria-label="ผ่อนดาวน์กี่งวด" inputMode="numeric" maxLength={2} className={cn(fill, "w-14 text-center")} value={terms.down_count} onChange={event => type("down_count")(event.target.value)} />,
          conditions: <ItemBoxes isOnPaper name="conditions" label="เงื่อนไข" defaultValue={last?.conditions} />, freebies: <ItemBoxes isOnPaper name="freebies" label="ของแถม" defaultValue={last?.freebies} /> }} />} />
    {dialog}
  </>;
}
