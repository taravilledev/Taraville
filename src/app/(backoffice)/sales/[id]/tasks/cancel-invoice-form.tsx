"use client";

import { useState, type ReactNode } from "react";
import type { ActionState } from "@/app/(backoffice)/walkin/action-form";
import { SideRows } from "@/components/detail-columns";
import { LongField, Tick } from "./form-parts";
import { PaperForm, type Stop } from "./paper-form";

/** Cancelling an invoice nobody has paid yet, with that invoice beside the form. */
export function CancelInvoiceForm({ action, paper, facts, effect }: {
  action: (state: ActionState, data: FormData) => Promise<ActionState>; paper: ReactNode; facts: [string, ReactNode][]; effect: string;
}) {
  const [reason, setReason] = useState(""), [isSure, setIsSure] = useState(false);
  const stop: Stop | null = !reason.trim() ? { why: "ใส่เหตุผลที่ยกเลิกก่อน", field: "reason" } : !isSure ? { why: "ติ๊กยืนยันก่อน", field: "confirmed", isTick: true } : null;
  return <PaperForm action={action} label="ยืนยันยกเลิกใบแจ้งชำระ" title="ยกเลิกได้เฉพาะฉบับที่ยังไม่มีเงินเข้า" note={effect} stop={stop} isDirty={!!reason} paper={paper} side={<>
    <section className="grid gap-2"><strong>ฉบับที่จะยกเลิก</strong><SideRows rows={facts} /></section>
    <LongField name="reason" label="เหตุผลที่ยกเลิก" maxLength={1000} value={reason} onChange={setReason} />
    <Tick name="confirmed" checked={isSure} onChange={event => setIsSure(event.target.checked)}>ยืนยันยกเลิกใบแจ้งชำระฉบับนี้</Tick>
  </>} />;
}
