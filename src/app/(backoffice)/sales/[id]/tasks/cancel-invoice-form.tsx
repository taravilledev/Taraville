"use client";

import { useState, type ReactNode } from "react";
import type { ActionState } from "@/app/(backoffice)/walkin/action-form";
import { SideRows } from "@/components/detail-columns";
import { LongField } from "./form-parts";
import { Tick, useSure } from "./sure-tick";
import { PaperForm, type Stop } from "./paper-form";

/** Cancelling an invoice nobody has paid yet, or a billing note, with that paper beside the form. */
export function CancelInvoiceForm({ action, paper, facts, effect, title = "ยกเลิกได้เฉพาะฉบับที่ยังไม่มีเงินเข้า", confirm = { label: "ยืนยันยกเลิกใบแจ้งชำระ", tick: "ยืนยันยกเลิกใบแจ้งชำระฉบับนี้" } }: {
  action: (state: ActionState, data: FormData) => Promise<ActionState>; paper: ReactNode; facts: [string, ReactNode][]; effect: string;
  title?: string; /** The button and the tick name the paper; whole phrases, so the manual check finds them. */ confirm?: { label: string; tick: string };
}) {
  const [reason, setReason] = useState(""), sure = useSure(reason);
  const stop: Stop | null = !reason.trim() ? { why: "ใส่เหตุผลที่ยกเลิกก่อน", field: "reason" } : sure.stop;
  return <PaperForm action={action} label={confirm.label} title={title} note={effect} stop={stop} isDirty={!!reason} paper={paper} side={<>
    <section className="grid gap-2"><strong>ฉบับที่จะยกเลิก</strong><SideRows rows={facts} /></section>
    <LongField name="reason" label="เหตุผลที่ยกเลิก" maxLength={1000} value={reason} onChange={setReason} />
    <Tick {...sure.tick}>{confirm.tick}</Tick>
  </>} />;
}
