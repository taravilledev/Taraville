"use client";

import { useActionState, useState, type ReactNode } from "react";
import type { ActionState } from "@/app/(backoffice)/walkin/action-form";
import { checkRowClass } from "@/components/check-row";
import { formErrorClass } from "@/components/form-feedback";
import { panelClass } from "@/components/panel";
import { Button } from "@/components/ui/button";
import { addMonths, formatDate } from "@/lib/sales/date";
import { formatMoney } from "@/lib/sales/money";
import { cn } from "@/lib/utils";
import type { PaperFacts } from "../../documents/[id]/contract-form-paper";
import { SlipUpload } from "../../slip-upload";
import { Pencil } from "lucide-react";

/** Step 2: the signed copy, the paper it must match, and the payments that signing opens. */
export function ContractSign({ action, caseId, facts, agreements, contractDate, today, summaryId, blocked, onEdit, children }: {
  action: (state: ActionState, data: FormData) => Promise<ActionState>; caseId: string; facts: PaperFacts; agreements: number; contractDate: string; today: string;
  summaryId: string | null; blocked: string; onEdit: (link: HTMLElement) => void; children: ReactNode;
}) {
  const [proof, setProof] = useState({ path: "", isPending: false });
  const [isConfirmed, setIsConfirmed] = useState(false);
  const [state, submit, isPending] = useActionState(action, { error: "" });
  const { summary, instalments } = facts;
  const rows = [["วันทำสัญญา", "รับเงินได้ทันที", summary.contract_cents],
    ...Array.from({ length: instalments?.count ?? 0 }, (_, index) => [`เงินดาวน์งวด ${index + 1}`, summary.down_date ? formatDate(addMonths(summary.down_date, index)) : "ยังไม่ได้นัดวัน",
      index + 1 === instalments?.count ? instalments.last : instalments?.each]), ["ยอดคงเหลือ", "วันโอนกรรมสิทธิ์", summary.balance_cents]].filter(([, , cents]) => cents && cents !== "0");
  const missing = blocked || (contractDate > today ? `บันทึกได้ตั้งแต่วันที่ทำสัญญา ${formatDate(contractDate)}` : proof.isPending ? "รอไฟล์อัปโหลดเสร็จก่อน"
    : !proof.path ? "แนบสัญญาที่ลงนามแล้วก่อนบันทึก" : !isConfirmed ? "ติ๊กยืนยันก่อนบันทึก" : "");
  return <form action={submit} onReset={event => event.preventDefault()} className="grid gap-4">
    <SlipUpload caseId={caseId} title="สัญญาที่ลงนามแล้ว (ต้องแนบ)" category="agreement" isRequired path={proof.path} isPending={proof.isPending}
      hint={`รวมสัญญา 3 แผ่น${agreements ? `และบันทึกแนบท้าย ${agreements} ฉบับ` : ""}เป็น PDF ไฟล์เดียว ไม่เกิน 10 MB`}
      onChange={(path, pending) => { setProof({ path, isPending: pending }); setIsConfirmed(false); }} />
    {children}
    <section className={cn(panelClass, "grid gap-3")}>
      <div className="flex flex-wrap items-center justify-between gap-2"><strong>บันทึกแล้วระบบจะตั้งงวดตามนี้</strong>
        <Button type="button" variant="outline" size="auto" onClick={event => onEdit(event.currentTarget)}><Pencil aria-hidden="true" />แก้ที่สรุปการจอง</Button></div>
      <table className="w-full border-collapse"><thead className="sr-only"><tr><th scope="col">งวด</th><th scope="col">กำหนดชำระ</th><th scope="col">ยอด (บาท)</th></tr></thead>
        <tbody>{rows.map(([label, due, cents]) => <tr key={label} className="border-b"><th scope="row" className="py-2 text-start font-normal">{label}</th>
          <td className="py-2 text-muted-foreground">{due}</td><td className="py-2 text-end font-bold tabular-nums">{formatMoney(cents ?? "0")}</td></tr>)}</tbody></table>
      <input type="hidden" name="summary_id" value={summaryId ?? ""} /><input type="hidden" name="down_count" value={instalments?.count ?? 0} />
      <label className={checkRowClass}><input type="checkbox" name="confirmed" checked={isConfirmed} onChange={event => setIsConfirmed(event.target.checked)} />ลงนามครบทุกฉบับ ตรงกับเอกสารด้านบน และรับเงินจองครบแล้ว</label>
      {state.error && <p className={formErrorClass} role="alert">{state.error}</p>}
      <div className="flex flex-wrap items-center justify-between gap-3"><p role="status" className={cn("m-0", blocked ? "text-destructive" : missing ? "text-muted-foreground" : "text-success-ink")}>{missing || "พร้อมบันทึก"}</p>
        <Button type="submit" size="auto" disabled={isPending} aria-disabled={!!missing || undefined} className="aria-disabled:opacity-60" onClick={event => { if (missing) event.preventDefault(); }}>
          {isPending ? "กำลังบันทึก…" : "บันทึกสัญญาที่ลงนามแล้ว"}</Button></div>
    </section>
  </form>;
}
