"use client";

import { useRef, useState } from "react";
import type { ActionState } from "@/app/(backoffice)/walkin/action-form";
import { checkRowClass } from "@/components/check-row";
import { formatDate, todayInBangkok } from "@/lib/sales/date";
import type { IssuerIdentity } from "@/lib/sales/financial-models";
import { formatMoney } from "@/lib/sales/money";
import type { PaperCustomer } from "@/lib/sales/paper-customer";
import { cn } from "@/lib/utils";
import type { PanelSource } from "../../documents/[id]/paper-word";
import { documentDate } from "../../documents/[id]/receipt-paper";
import { fill, PaperShut } from "./contract-places";
import { MoneyPaper, type PaperBrand } from "./money-paper";
import { PaperForm, type Stop } from "./paper-form";
import { usePaperPanels, type Panel } from "./use-paper-panels";

/** Issuing an invoice: the printed invoice itself, with only its due date open to fill. */
export function InvoicePaper({ action, brand, customer, issuer, plot, houseName, label, amountCents, grossCents, creditCents, receivedCents, lines, suggestedDueDate = "", acceptanceDate, before, hiddenFields = {}, panels }: {
  action: (state: ActionState, data: FormData) => Promise<ActionState>;
  brand: PaperBrand; customer: PaperCustomer; issuer?: IssuerIdentity | null; plot?: string | null; houseName?: string | null;
  label: string; amountCents: string; grossCents: string; creditCents?: string; receivedCents?: string; lines?: { label: string; amount_cents: string }[];
  suggestedDueDate?: string; hiddenFields?: Record<string, string>; panels: Partial<Record<PanelSource, Panel>>;
  /** The contract counts the due date from the day the work was accepted, so `suggestedDueDate` is then the only one allowed. */
  acceptanceDate?: string;
  /** What must have happened before this may be billed, ticked by the person who checked. */
  before?: { label: string; note: string };
}) {
  const paper = useRef<HTMLDivElement>(null);
  const { word, source, dialog } = usePaperPanels({ paper, panels });
  const [dueDate, setDueDate] = useState(suggestedDueDate);
  const [checked, setChecked] = useState("");
  const [isReady, setIsReady] = useState(!before);
  // Changing anything on the paper takes the tick away: there is no second screen to catch it.
  const shown = JSON.stringify([dueDate, customer, plot, issuer, label, amountCents, lines]);
  const isCreditSettled = amountCents === "0" && !!creditCents && creditCents !== "0";
  const fixedDate = acceptanceDate && { why: `นับจากวันที่ตรวจรับจริง ${formatDate(acceptanceDate)} อีก 30 วันปฏิทินตามสัญญา` };
  const stop: Stop | null = !dueDate ? { why: "เลือกวันครบกำหนดบนใบแจ้งชำระ", field: "due_date" } : !isReady ? { why: `ติ๊กยืนยันว่า${before?.label}ก่อน`, field: "before", isTick: true } : checked !== shown ? { why: "ติ๊กยืนยันก่อนออกใบแจ้งชำระ", field: "confirmed", isTick: true } : null;
  return <>
    <PaperForm action={action} label={isCreditSettled ? "บันทึกงวดที่ชำระครบด้วยเครดิตเดิม" : "ยืนยันออกใบแจ้งชำระ"} stop={stop} paperRef={paper}
      title={isCreditSettled ? "ชำระครบด้วยเครดิตเดิม" : `เรียกเก็บ ${formatMoney(amountCents)} บาท`} note={isCreditSettled ? "ไม่รับเงินใหม่และไม่ออกใบเสร็จซ้ำ" : "ยังไม่นับเป็นเงินรับจริงจนกว่าจะรับเงิน"}
      sources={[{ name: "วันครบกำหนดชำระ", ...fixedDate }, source("ข้อมูลลูกค้า", "customer", "full_name"), source("งวดและยอดเงิน", "deal", "amount"), ...(panels.unit ? [source("แปลงที่จอง", "unit", "unit")] : []), source("บริษัทผู้ออกเอกสาร", "company", "legal_name")]}
      side={<>
        {Object.entries(hiddenFields).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
        {fixedDate && <input type="hidden" name="due_date" value={dueDate} />}
        {before && <label className={cn(checkRowClass, "my-0")}><input type="checkbox" name="before" checked={isReady} onChange={event => setIsReady(event.target.checked)} /><span>{before.label}<small className="block text-muted-foreground">{before.note}</small></span></label>}
        {!!dueDate && dueDate < todayInBangkok() && <p className="m-0 text-warn-ink" role="status">วันครบกำหนดที่เลือกผ่านมาแล้ว</p>}
        <label className={cn(checkRowClass, "my-0")}><input type="checkbox" name="confirmed" checked={checked === shown} onChange={event => setChecked(event.target.checked ? shown : "")} />ตรวจงวด ยอดเงิน และวันครบกำหนดแล้ว</label>
      </>}
      paper={<MoneyPaper brand={brand} isPreview isDetachedHouse word={word} issuer={issuer} customer={customer} plot={plot} houseName={houseName} date={todayInBangkok()} label={label} amountCents={amountCents} isInstalment lines={lines}
        invoice={{ dueDate, grossCents, creditCents, receivedCents, acceptanceDate, isCreditSettled }}
        edit={{ dueDate: fixedDate ? <PaperShut id="due.due_date" label="วันครบกำหนดชำระ" shut={fixedDate}><strong>{documentDate(dueDate)}</strong></PaperShut> : <input className={cn(fill, "w-40")} type="date" name="due_date" aria-label="วันครบกำหนดชำระ" value={dueDate} onChange={event => setDueDate(event.target.value)} /> }} />} />
    {dialog}
  </>;
}
