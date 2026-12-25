"use client";

import { useState } from "react";
import type { ActionState } from "@/app/(backoffice)/walkin/action-form";
import { SideRows } from "@/components/detail-columns";
import { Status } from "@/components/status";
import { typedCents } from "@/lib/sales/adjustment-draft";
import type { AgreementDetail } from "@/lib/sales/agreement-models";
import { todayInBangkok } from "@/lib/sales/date";
import type { SavedDocument } from "@/lib/sales/financial-models";
import { formatMoney } from "@/lib/sales/money";
import { respreadTransfer } from "@/lib/sales/transfer-day";
import type { PaperWord } from "../../documents/[id]/paper-word";
import { readReceipt, SavedReceipt } from "../../documents/[id]/saved-money-paper";
import { Choices, LongField, MoneyField, Tick, useProof } from "./form-parts";
import { PaperForm, type Stop } from "./paper-form";

type Action = (state: ActionState, data: FormData) => Promise<ActionState>;
const faults = [["words", "ข้อความผิด"], ["amount", "ยอดรับจริงผิด"]] as const;

/** One question: what is wrong with this receipt. An action is only given to someone who may use it. The receipt that replaces it is drawn as it is typed. */
export function FixReceiptForm({ doc, customer, caseId, instalments = [], fixWords, fixAmount, canIssue }: { doc: SavedDocument;
  /** As they are today: the new receipt does not repeat an address that has changed since. */
  customer: SavedDocument["customer_snapshot"]; caseId: string; instalments?: AgreementDetail["instalments"]; fixWords?: Action; fixAmount?: Action; canIssue: boolean }) {
  const receipt = readReceipt(doc), isCancelled = doc.state === "cancelled";
  const [fault, setFault] = useState<"words" | "amount">(fixWords ? "words" : "amount");
  const [reason, setReason] = useState(""), [description, setDescription] = useState(""), [amount, setAmount] = useState("");
  const [isSure, setIsSure] = useState(false);
  const proof = useProof({ caseId, category: "payment", title: "หลักฐานยอดที่รับจริง (ต้องแนบ)", missing: "แนบหลักฐานยอดที่รับจริงก่อน" });
  const action = fault === "words" ? fixWords : fixAmount;
  if (!action) return null;

  const isWords = fault === "words", cents = typedCents(amount), hasAmount = cents !== null && cents !== "0" && cents !== receipt.amount_cents;
  const lines = isWords || !doc.lines?.length ? doc.lines : hasAmount ? respreadTransfer(instalments, doc.lines, receipt.amount_cents, cents) : null;
  const isReplaced = isWords ? !!description.trim() : hasAmount;
  const tick: Stop | null = isSure ? null : { why: "ติ๊กยืนยันก่อน", field: "confirmed", isTick: true };
  const noReason: Stop | null = reason.trim() ? null : { why: "ใส่เหตุผลที่แก้ก่อน", field: "reason" };
  const stop = isWords
    ? (isCancelled && !description.trim() ? { why: "ใบนี้ยกเลิกแล้ว ใส่รายละเอียดของใบเสร็จทดแทนก่อน", field: "description" } : noReason ?? tick)
    : !hasAmount ? { why: cents === receipt.amount_cents ? "ยอดนี้เท่ากับใบเสร็จเดิม" : "ใส่ยอดที่รับจริง มากกว่า 0 และทศนิยมไม่เกิน 2 ตำแหน่ง", field: "amount" } : noReason ?? proof.stop ?? tick;
  const change = { replaces_number: doc.number, replacement_reason: reason.trim() };
  const typed: PaperWord = (_source, name, shown) => name === (isWords ? "label" : "amount") ? <span className="text-primary">{shown}</span> : shown;

  return <PaperForm action={action} label={isWords ? "บันทึกการแก้ไขใบเสร็จ" : "ยืนยันยอดรับจริงที่ถูกต้อง"} stop={stop} isDirty={!!(reason || description || amount || proof.path)}
    title={isReplaced ? isCancelled ? "ออกใบเสร็จทดแทน" : "ยกเลิกใบเดิม แล้วออกใบทดแทน" : isWords ? "ยกเลิกใบเสร็จอย่างเดียว ไม่ออกใบใหม่" : "แก้ยอดที่รับจริง"}
    note={isWords ? "ยอดรับเงินจริงและยอดจัดสรรจะคงเดิม" : "ยอดที่รับแล้วของโครงการนี้จะเปลี่ยนตามยอดใหม่"}
    paper={<>
      <p role="status" className="m-0 text-muted-foreground">{isReplaced ? `ใบเสร็จที่จะออกแทน ${doc.number}` : `ใบเสร็จ ${doc.number} ที่กำลังแก้`}</p>
      {isReplaced ? <SavedReceipt isPreview notice="ตัวอย่าง ยังไม่ออกเลข" word={typed} doc={{ ...doc, number: null, document_date: todayInBangkok(), lines, customer_snapshot: customer, payload: { ...doc.payload, building_type: "detached_house" } }}
        payload={{ ...receipt, ...change, ...(isWords ? { description: description.trim() } : { amount_cents: cents!, confirmed_by_name: "" }) }} />
        : <SavedReceipt isPreview doc={doc} />}
    </>}
    side={<>
      <SideRows rows={[["ใบเสร็จ", doc.number], ["ยอดในใบเสร็จ", `${formatMoney(receipt.amount_cents)} บาท`], ...(isCancelled ? [["สถานะ", <Status key="state" tone="inactive">ยกเลิกแล้ว</Status>] as [string, React.ReactNode]] : [])]} />
      {fixWords && fixAmount && <Choices name="fault" legend="อะไรผิด" options={faults} value={fault} onChange={next => { setFault(next); setIsSure(false); }} />}
      {isWords ? canIssue && <LongField name="description" label="รายละเอียดในใบเสร็จทดแทน" hint={isCancelled ? undefined : "เว้นว่าง = ยกเลิกอย่างเดียว ไม่ออกใบใหม่"} maxLength={1000} value={description} onChange={setDescription} />
        : <MoneyField name="amount" label="ยอดที่รับจริง (บาท)" hint={doc.lines?.length && hasAmount && !lines ? "ระบบแยกยอดตามรายการวันโอนให้ตอนบันทึก" : undefined} value={amount} onChange={setAmount} />}
      <LongField name="reason" label="เหตุผล" maxLength={1000} value={reason} onChange={setReason} />
      <div hidden={isWords}>{proof.field}</div>
      <Tick name="confirmed" checked={isSure} onChange={event => setIsSure(event.target.checked)}>{isWords ? "ยืนยันการแก้ไขเอกสารฉบับนี้" : "ตรวจสอบหลักฐานยอดรับจริงแล้ว รายการนี้เป็นการแก้บันทึก"}</Tick>
    </>} />;
}
