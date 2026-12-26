"use client";

import { useActionState, useState } from "react";
import type { ActionState } from "@/app/(backoffice)/walkin/action-form";
import { checkRowClass } from "@/components/check-row";
import { Button } from "@/components/ui/button";
import { addMonths, formatDate } from "@/lib/sales/date";
import { formatMoney } from "@/lib/sales/money";
import type { PaperFacts } from "../../documents/[id]/contract-form-paper";
import { SlipUpload } from "../../slip-upload";
import { PaperFinish, PaperSide } from "./paper-frame";
import { Pencil } from "lucide-react";

/** Step 2, beside the paper it must match: the signed copy and the payments that signing opens. */
export function ContractSign({ action, caseId, facts, agreements, contractDate, today, summaryId, blocked, onEdit }: {
  action: (state: ActionState, data: FormData) => Promise<ActionState>; caseId: string; facts: PaperFacts; agreements: number; contractDate: string; today: string;
  summaryId: string | null; blocked: string; onEdit?: (button: HTMLElement) => void;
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
  return <form action={submit} onReset={event => event.preventDefault()} className="contents">
    <PaperSide><SlipUpload caseId={caseId} title="สัญญาที่ลงนามแล้ว (ต้องแนบ)" category="agreement" isRequired path={proof.path} isPending={proof.isPending}
      hint={`รวมสัญญา 3 แผ่น${agreements ? `และบันทึกแนบท้าย ${agreements} ฉบับ` : ""}เป็น PDF ไฟล์เดียว ไม่เกิน 10 MB`}
      onChange={(path, pending) => { setProof({ path, isPending: pending }); setIsConfirmed(false); }} />
    <section className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2"><strong>บันทึกแล้วระบบจะตั้งงวดตามนี้</strong>
        {onEdit && <Button type="button" variant="outline" size="auto" onClick={event => onEdit(event.currentTarget)}><Pencil aria-hidden="true" />แก้ที่สรุปการจอง</Button>}</div>
      <table className="w-full border-collapse"><thead className="sr-only"><tr><th scope="col">งวด</th><th scope="col">กำหนดชำระ</th><th scope="col">ยอด (บาท)</th></tr></thead>
        <tbody>{rows.map(([label, due, cents]) => <tr key={label} className="border-b"><th scope="row" className="py-2 text-start font-normal">{label}</th>
          <td className="py-2 text-muted-foreground">{due}</td><td className="py-2 text-end font-bold tabular-nums">{formatMoney(cents ?? "0")}</td></tr>)}</tbody></table>
      <input type="hidden" name="summary_id" value={summaryId ?? ""} /><input type="hidden" name="down_count" value={instalments?.count ?? 0} />
      <label className={checkRowClass}><input type="checkbox" name="confirmed" checked={isConfirmed} onChange={event => setIsConfirmed(event.target.checked)} />ลงนามครบทุกฉบับ ตรงกับสัญญาบนหน้านี้ และรับเงินจองครบแล้ว</label>
    </section></PaperSide>
    <PaperFinish tone={blocked ? "stop" : missing ? "wait" : "ready"} note={missing || "พร้อมบันทึก"} error={state.error}>
      <Button type="submit" size="auto" disabled={isPending} aria-disabled={!!missing || undefined} className="aria-disabled:opacity-60" onClick={event => { if (missing) event.preventDefault(); }}>
        {isPending ? "กำลังบันทึก…" : "บันทึกสัญญาที่ลงนามแล้ว"}</Button>
    </PaperFinish>
  </form>;
}
