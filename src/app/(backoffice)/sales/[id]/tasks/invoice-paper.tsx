"use client";

import { useRef, useState } from "react";
import type { ActionState } from "@/app/(backoffice)/walkin/action-form";
import { checkRowClass } from "@/components/check-row";
import { todayInBangkok } from "@/lib/sales/date";
import type { IssuerIdentity } from "@/lib/sales/financial-models";
import { formatMoney } from "@/lib/sales/money";
import { cn } from "@/lib/utils";
import type { PanelSource } from "../../documents/[id]/paper-word";
import { TaravilleReceiptPaper } from "../../documents/[id]/taraville-receipt-paper";
import { fill } from "./contract-places";
import { PaperForm, type Stop } from "./paper-form";
import { usePaperPanels, type Panel } from "./use-paper-panels";

/** Issuing a Taraville invoice: the printed invoice itself, with only its due date open to fill. */
export function InvoicePaper({ action, customer, issuer, plot, houseName, label, amountCents, grossCents, creditCents, receivedCents, lines, suggestedDueDate = "", panels }: {
  action: (state: ActionState, data: FormData) => Promise<ActionState>;
  customer: { full_name: string; address?: string; phone?: string }; issuer?: IssuerIdentity | null; plot?: string | null; houseName?: string | null;
  label: string; amountCents: string; grossCents: string; creditCents?: string; receivedCents?: string; lines?: { label: string; amount_cents: string }[];
  suggestedDueDate?: string; panels: Record<PanelSource, Panel>;
}) {
  const paper = useRef<HTMLDivElement>(null);
  const { word, source, dialog } = usePaperPanels({ paper, panels });
  const [dueDate, setDueDate] = useState(suggestedDueDate);
  const [checked, setChecked] = useState("");
  // Changing anything on the paper takes the tick away: there is no second screen to catch it.
  const shown = JSON.stringify([dueDate, customer, plot, issuer, label, amountCents, lines]);
  const isCreditSettled = amountCents === "0" && !!creditCents && creditCents !== "0";
  const stop: Stop | null = !dueDate ? { why: "เลือกวันครบกำหนดบนใบแจ้งชำระ", field: "due_date" } : checked !== shown ? { why: "ติ๊กยืนยันก่อนออกใบแจ้งชำระ", field: "confirmed", isTick: true } : null;
  return <>
    <PaperForm action={action} label={isCreditSettled ? "บันทึกงวดที่ชำระครบด้วยเครดิตเดิม" : "ยืนยันออกใบแจ้งชำระ"} stop={stop} paperRef={paper}
      title={isCreditSettled ? "ชำระครบด้วยเครดิตเดิม" : `เรียกเก็บ ${formatMoney(amountCents)} บาท`} note="ยังไม่นับเป็นเงินรับจริงจนกว่าจะรับเงิน"
      sources={[{ name: "วันครบกำหนดชำระ" }, source("ข้อมูลลูกค้า", "customer", "full_name"), source("งวดและยอดเงิน", "deal", "amount"), source("แปลงที่จอง", "unit", "unit"), source("บริษัทผู้ออกเอกสาร", "company", "legal_name")]}
      side={<>
        {!!dueDate && dueDate < todayInBangkok() && <p className="m-0 text-warn-ink" role="status">วันครบกำหนดที่เลือกผ่านมาแล้ว</p>}
        <label className={cn(checkRowClass, "my-0")}><input type="checkbox" name="confirmed" checked={checked === shown} onChange={event => setChecked(event.target.checked ? shown : "")} />ตรวจงวด ยอดเงิน และวันครบกำหนดแล้ว</label>
      </>}
      paper={<TaravilleReceiptPaper isPreview word={word} issuer={issuer} customer={customer} plot={plot} houseName={houseName} date={todayInBangkok()} label={label} amountCents={amountCents} isInstalment lines={lines}
        invoice={{ dueDate, grossCents, creditCents, receivedCents, isCreditSettled }}
        edit={{ dueDate: <input className={cn(fill, "w-40")} type="date" name="due_date" aria-label="วันครบกำหนดชำระ" value={dueDate} onChange={event => setDueDate(event.target.value)} /> }} />} />
    {dialog}
  </>;
}
