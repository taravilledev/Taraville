"use client";

import { useState } from "react";
import type { ActionState } from "@/app/(backoffice)/walkin/action-form";
import { Input } from "@/components/ui/input";
import { amendProblem, amendTotals, typedCents, type AmendRow } from "@/lib/sales/adjustment-draft";
import { formatMoney } from "@/lib/sales/money";
import type { PaperHead } from "../../documents/[id]/adjustment-paper";
import { Choices, DraftAdjustment, Effect, LongField, Tick, useProof } from "./form-parts";
import { PaperForm, type Stop } from "./paper-form";

const plain = (cents: string) => formatMoney(cents).replaceAll(",", "");
export type AmendInstalment = { id: string; label: string; gross_cents: string; credit_cents: string };

/** New amounts for a signed contract. The agreement that gets a number is drawn beside them; the contract itself stays as signed. */
export function AmendForm({ action, caseId, head, contractId, instalments }: {
  action: (state: ActionState, data: FormData) => Promise<ActionState>; caseId: string; head: PaperHead | null; contractId?: string; instalments: AmendInstalment[];
}) {
  const [rows, setRows] = useState<AmendRow[]>(() => instalments.map(row => ({ id: row.id, label: row.label, oldGross: row.gross_cents, gross: plain(row.gross_cents), credit: plain(row.credit_cents) })));
  const [work, setWork] = useState<"" | "on">("");
  const [reason, setReason] = useState(""), [agreement, setAgreement] = useState(""), [isSure, setIsSure] = useState(false);
  const proof = useProof({ caseId, category: "agreement", title: "ข้อตกลงที่ลงนามแล้ว (ต้องแนบ)", missing: "แนบข้อตกลงที่ลงนามแล้วก่อน" });
  const totals = amendTotals(rows);
  const revised = rows.flatMap(row => { const gross_cents = typedCents(row.gross), credit_cents = typedCents(row.credit); return gross_cents && credit_cents ? [{ id: row.id, gross_cents, credit_cents }] : []; });
  const stop: Stop | null = amendProblem(rows) ?? (!reason.trim() ? { why: "ใส่เหตุผลที่แก้ก่อน", field: "reason" }
    : !agreement.trim() ? { why: "ใส่รายละเอียดข้อตกลงที่ลงนามก่อน", field: "agreement" }
    : proof.stop ?? (isSure ? null : { why: "ติ๊กยืนยันก่อน", field: "confirmed", isTick: true }));
  const change = BigInt(totals?.change ?? "0"), isMore = change > BigInt(0);
  const type = (id: string, key: "gross" | "credit") => (value: string) => setRows(now => now.map(row => row.id === id ? { ...row, [key]: value.replaceAll(",", "") } : row));

  return <PaperForm action={action} label="บันทึกข้อตกลงแก้ไขสัญญา" title="สัญญาเดิมยังอยู่ ข้อตกลงนี้แนบเพิ่มเข้าไป" note="ยอดงวดตามสัญญาจะถูกแทนด้วยข้อตกลงนี้ ใบเสร็จและเงินรับเดิมยังอยู่" stop={stop}
    isDirty={!!(reason || agreement || work || proof.path || change) || rows.some((row, index) => row.credit !== plain(instalments[index].credit_cents))}
    paper={<>
      {contractId && <p className="m-0 text-muted-foreground">แก้จากสัญญาที่ลงนามแล้ว <a href={`/sales/documents/${contractId}`} target="_blank" rel="noopener">เปิดดูสัญญาเดิม</a></p>}
      <DraftAdjustment head={head} adjustment={{ reason, agreement_text: agreement, total_cents: totals?.total, prints_schedule: true, previous_schedule: instalments, revised_amounts: revised }} />
    </>}
    side={<>
      <section className="@container grid gap-2" aria-label="ยอดแต่ละงวด">
        <div aria-hidden="true" className="hidden grid-cols-[minmax(0,1fr)_8rem_6.5rem] gap-2 text-sm text-muted-foreground @min-[23rem]:grid"><span>งวด</span><span className="text-right">ยอดใหม่</span><span className="text-right">เครดิต</span></div>
        {rows.map(row => <fieldset key={row.id} className="m-0 grid min-w-0 grid-cols-2 items-center gap-2 border-0 border-t p-0 pt-2 @max-[23rem]:first-of-type:border-t-0 @min-[23rem]:grid-cols-[minmax(0,1fr)_8rem_6.5rem]">
          <legend className="sr-only">{row.label}</legend><input type="hidden" name="instalment_id" value={row.id} />
          <span className="col-span-2 min-w-0 wrap-anywhere @min-[23rem]:col-span-1">{row.label}<small className="block text-muted-foreground">เดิม {formatMoney(row.oldGross)}</small></span>
          {(["gross", "credit"] as const).map(key => <label key={key} className="grid min-w-0 gap-1"><span className="text-sm text-muted-foreground @min-[23rem]:sr-only">{key === "gross" ? "ยอดใหม่ (บาท)" : "เครดิตที่ใช้ (บาท)"}</span>
            <Input name={`${key}_${row.id}`} inputMode="decimal" maxLength={20} className="text-right tabular-nums" value={row[key]} onChange={event => type(row.id, key)(event.target.value)} /></label>)}
        </fieldset>)}
        <p role="status" className="m-0 flex justify-between gap-3 border-t pt-2 font-semibold"><span>{!totals ? "ยอดรวมใหม่" : change ? `ยอดรวม${isMore ? "เพิ่ม" : "ลด"}` : "ยอดรวมเท่าเดิม"}</span>
          <span className="tabular-nums">{!totals ? "—" : `${formatMoney(change ? (isMore ? change : -change).toString() : totals.total)} บาท`}</span></p>
      </section>
      <Choices name="work_changed" legend="ขอบเขตงาน" options={[["", "ไม่เปลี่ยน"], ["on", "เปลี่ยน"]]} value={work} onChange={setWork} />
      {work && <Effect>ต้องตรวจรับงานใหม่ และใบแจ้งชำระงวดงานเดิมจะถูกยกเลิก</Effect>}
      <LongField name="reason" label="เหตุผล" maxLength={1000} value={reason} onChange={setReason} />
      <LongField name="agreement" label="รายละเอียดข้อตกลงที่ลงนาม" maxLength={100000} value={agreement} onChange={setAgreement} />
      {proof.field}
      <Tick name="confirmed" checked={isSure} onChange={event => setIsSure(event.target.checked)}>ตรวจสอบยอดและหลักฐานข้อตกลงที่ลงนามแล้ว</Tick>
    </>} />;
}
