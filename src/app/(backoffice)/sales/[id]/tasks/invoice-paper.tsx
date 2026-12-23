"use client";

import { useState } from "react";
import { ActionForm, type ActionState } from "@/app/(backoffice)/walkin/action-form";
import { checkRowClass } from "@/components/check-row";
import { todayInBangkok } from "@/lib/sales/date";
import type { IssuerIdentity } from "@/lib/sales/financial-models";
import { formatMoney } from "@/lib/sales/money";
import { cn } from "@/lib/utils";
import { TaravilleReceiptPaper } from "../../documents/[id]/taraville-receipt-paper";
import { fill, FillHint } from "./receive-paper";

/** Issuing a Taraville invoice: the printed invoice itself, with only its due date open to fill. */
export function InvoicePaper({ action, customer, issuer, plot, houseName, label, amountCents, grossCents, creditCents, receivedCents, lines, suggestedDueDate = "" }: {
  action: (state: ActionState, data: FormData) => Promise<ActionState>;
  customer: { full_name: string; address?: string; phone?: string }; issuer?: IssuerIdentity | null; plot?: string | null; houseName?: string | null;
  label: string; amountCents: string; grossCents: string; creditCents?: string; receivedCents?: string; lines?: { label: string; amount_cents: string }[];
  suggestedDueDate?: string;
}) {
  const [dueDate, setDueDate] = useState(suggestedDueDate);
  const [checkedDate, setCheckedDate] = useState("");
  const isCreditSettled = amountCents === "0" && !!creditCents && creditCents !== "0";
  const isPast = !!dueDate && dueDate < todayInBangkok();
  return <ActionForm action={action} label={isCreditSettled ? "บันทึกงวดที่ชำระครบด้วยเครดิตเดิม" : "ยืนยันออกใบแจ้งชำระ"}>
    <div className="mx-auto mb-3 max-w-[247mm]"><FillHint paper="ใบแจ้งชำระ" /></div>
    <TaravilleReceiptPaper isPreview issuer={issuer} customer={customer} plot={plot} houseName={houseName} date={todayInBangkok()} label={label} amountCents={amountCents} isInstalment lines={lines}
      invoice={{ dueDate, grossCents, creditCents, receivedCents, isCreditSettled }}
      edit={{ dueDate: <input className={cn(fill, "w-40")} type="date" name="due_date" aria-label="วันครบกำหนดชำระ" required value={dueDate} onChange={event => setDueDate(event.target.value)} /> }} />
    <section className="mx-auto mb-4 grid max-w-[247mm] gap-3 rounded-md border border-line-strong bg-background p-4 [&_p]:m-0" aria-label="ตรวจก่อนออกใบแจ้งชำระ">
      <div aria-live="polite"><strong>{isCreditSettled ? "ชำระครบด้วยเครดิตเดิม" : `เรียกเก็บ ${formatMoney(amountCents)} บาท`}</strong>
        <p className={!dueDate || isPast ? "text-warn-ink" : "text-muted-foreground"}>{!dueDate ? "เลือกวันครบกำหนดบนใบแจ้งชำระ" : isPast ? "วันครบกำหนดที่เลือกผ่านมาแล้ว" : "ยังไม่นับเป็นเงินรับจริงจนกว่าจะรับเงิน"}</p></div>
      <label className={cn(checkRowClass, "my-0")}><input type="checkbox" name="confirmed" required checked={!!dueDate && checkedDate === dueDate} onChange={event => setCheckedDate(event.target.checked ? dueDate : "")} />ตรวจงวด ยอดเงิน และวันครบกำหนดแล้ว</label>
    </section>
  </ActionForm>;
}
