"use client";

import { useState } from "react";
import Link from "next/link";
import type { ActionState } from "@/app/(backoffice)/walkin/action-form";
import { SideRows } from "@/components/detail-columns";
import { Notice } from "@/components/notice";
import { cancelText, closingAmounts, refundChoices, retainedFor, typedCents, type RefundChoice } from "@/lib/sales/adjustment-draft";
import { formatMoney } from "@/lib/sales/money";
import type { PaperHead } from "../../documents/[id]/adjustment-paper";
import { Choices, DraftAdjustment, Effect, LongField, MoneyField, useProof } from "./form-parts";
import { Tick, useSure } from "./sure-tick";
import { PaperForm, type Stop } from "./paper-form";

/** Ending a project for good. A quality-house project agrees what the company is owed; a Taraville one says how much goes back, and lets the plot go (ADR 0087). */
export function CloseForm({ action, caseId, head, isTaraville, received, plot, waiting }: {
  action: (state: ActionState, data: FormData) => Promise<ActionState>; caseId: string; head: PaperHead | null; isTaraville: boolean;
  /** Null for someone who cannot see the money. */
  received: string | null; plot?: string;
  /** Payments nobody has confirmed yet: closing rejects them. */
  waiting: { count: number; cents: string };
}) {
  const [choice, setChoice] = useState<RefundChoice>("none");
  const [kept, setKept] = useState(""), [reason, setReason] = useState(""), [agreement, setAgreement] = useState("");
  const proof = useProof({ caseId, category: "agreement", title: isTaraville ? "เอกสารยกเลิกที่ลงนามแล้ว (ต้องแนบ)" : "ข้อตกลงที่ลงนามแล้ว (ต้องแนบ)",
    missing: isTaraville ? "แนบเอกสารยกเลิกที่ลงนามแล้วก่อน" : "แนบข้อตกลงที่ลงนามแล้วก่อน" });
  const sure = useSure(choice, kept, reason, agreement, proof.path);
  const retained = isTaraville ? retainedFor(choice, received ?? "0", kept) : typedCents(kept);
  const amounts = received === null ? {} : closingAmounts(received, retained);
  const stop: Stop | null = retained === null ? { why: isTaraville ? "ใส่ยอดที่บริษัทเก็บไว้เป็นบาท" : "ใส่ยอดที่บริษัทมีสิทธิ์ได้รับเป็นบาท", field: "retained" }
    : isTaraville && received !== null && BigInt(retained) > BigInt(received) ? { why: `เก็บไว้ได้ไม่เกินยอดที่รับแล้ว ${formatMoney(received)} บาท`, field: "retained" }
    : !reason.trim() ? { why: isTaraville ? "ใส่เหตุผลที่ยกเลิกก่อน" : "ใส่เหตุผลก่อน", field: "reason" }
    : !isTaraville && !agreement.trim() ? { why: "ใส่รายละเอียดข้อตกลงที่ลงนามก่อน", field: "agreement" }
    : proof.stop ?? sure.stop;
  const text = isTaraville ? cancelText(choice, reason) : agreement;
  const due = [["ลูกค้าต้องชำระเพิ่ม", amounts.remaining_cents], ["ต้องคืนลูกค้า", amounts.refund_due_cents]].find(([, cents]) => cents && cents !== "0");
  const choices = (Object.keys(refundChoices) as RefundChoice[]).map(key => [key, refundChoices[key]] as const);

  return <PaperForm action={action} label={isTaraville ? "ยืนยันยกเลิก" : "ยืนยันปิดงานตามข้อตกลง"} title="ย้อนกลับไม่ได้" stop={stop} isDirty={!!(kept || reason || agreement || proof.path || choice !== "none")}
    note={isTaraville ? "ถ้าลูกค้ากลับมาต้องเปิดโครงการใหม่" : "หลังปิดงานออกใบแจ้งชำระงวดเดิมไม่ได้อีก"}
    paper={<DraftAdjustment head={head} adjustment={{ reason, agreement_text: text, ...amounts }} />}
    side={<>
      {waiting.count > 0 && <Notice role="alert" className="grid gap-2"><strong>มีเงินรอยืนยัน {waiting.count} รายการ รวม {formatMoney(waiting.cents)} บาท</strong>
        <span>{isTaraville ? "ยกเลิก" : "ปิดงาน"}ตอนนี้ ระบบจะปฏิเสธ{waiting.count > 1 ? "ทุกรายการ" : "รายการนี้"}และไม่นับเป็นเงินที่รับแล้ว ถ้าเงินเข้าจริง ให้ยืนยันรับเงินก่อน</span>
        <Link className="w-fit font-semibold underline" href={`/sales/${caseId}?tab=money#pending`} prefetch={false}>ไปตรวจเงินรอยืนยัน</Link></Notice>}
      {received !== null && <SideRows rows={[["รับมาแล้ว", `${formatMoney(received)} บาท`], ...(due ? [[due[0], `${formatMoney(due[1]!)} บาท`] as [string, string]] : [])]} />}
      {isTaraville && <Choices name="refund_choice" legend="เงินที่รับแล้ว" options={choices} value={choice} onChange={setChoice} />}
      {(!isTaraville || choice === "amount") && <MoneyField name="retained" label={isTaraville ? "ยอดที่บริษัทเก็บไว้ (บาท)" : "ยอดรวมที่บริษัทมีสิทธิ์ได้รับหลังปิดงาน (บาท)"} value={kept} onChange={setKept} />}
      <LongField name="reason" label={isTaraville ? "เหตุผลที่ยกเลิก" : "เหตุผล"} maxLength={1000} value={reason} onChange={setReason} />
      {!isTaraville && <LongField name="agreement" label="รายละเอียดข้อตกลงที่ลงนาม" maxLength={100000} value={agreement} onChange={setAgreement} />}
      {proof.field}
      <Effect>{isTaraville ? "ยกเลิกแล้วแปลงจะว่างให้ลูกค้ารายอื่นจองได้ทันที ใบแจ้งชำระที่ค้างจะถูกยกเลิก ส่วนการคืนเงินให้ขอ อนุมัติ และจ่ายในหน้าการเงินตามขั้นตอนเดิม"
        : "ข้อตกลงปิดงานแทนใบแจ้งชำระเดิมและหยุดออกงวดใหม่ ประวัติเงินรับ ใบเสร็จ และการคืนเงินยังอยู่"}</Effect>
      <Tick {...sure.tick}>{isTaraville ? `ตรวจยอดและเอกสารที่ลงนามแล้ว ยืนยันยกเลิก และปล่อย${plot ? ` ${plot} ` : "แปลง"}ให้ว่าง` : "ตรวจสอบยอดและหลักฐานข้อตกลงที่ลงนามแล้ว"}</Tick>
    </>} />;
}
