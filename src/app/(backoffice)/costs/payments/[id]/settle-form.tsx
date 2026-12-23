"use client";

import { useId, useState, useTransition, type FormEvent } from "react";
import { toast } from "sonner";
import { successMessage } from "@/lib/action-feedback";
import { bangkokToday, isPaidDate, PAID_DATE_RULE } from "@/lib/stock/payment-input";
import { primaryActionClass } from "@/components/action-link-styles";
import { formErrorClass } from "@/components/form-feedback";
import { Panel } from "@/components/panel";
import { Status } from "@/components/status";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { EVIDENCE_ACCEPT, EVIDENCE_RULE, isEvidenceFile, uploadEvidence } from "../../../stock/upload-evidence";
import { attachPaymentFile, settlePayment } from "../../actions";

/** On a payment recorded as waiting: the day it was paid, and the slip if there is one. It leaves the page once the payment is settled. */
export function SettleForm({ id, today, canAttach }: { id: string; today: string; canAttach: boolean }) {
  const field = useId();
  const [paidOn, setPaidOn] = useState(today);
  const [file, setFile] = useState<File | null>(null);
  const [fileKey, setFileKey] = useState(0);
  const [error, setError] = useState("");
  const [isPending, startTransition] = useTransition();

  async function save() {
    // The slip goes first: this form is gone once the payment is settled, and its error message with it.
    if (file) {
      const path = await uploadEvidence(id, "payment", file);
      const attached = path ? await attachPaymentFile({ id, path, requestId: crypto.randomUUID() }) : null;
      if (!attached || attached.error) { setError("แนบสลิปไม่สำเร็จ จึงยังไม่ได้บันทึกว่าจ่ายแล้ว กรุณาลองใหม่"); return; }
      setFile(null);
      setFileKey(key => key + 1);
    }
    const result = await settlePayment({ id, paidOn, requestId: crypto.randomUUID() });
    if (result?.error) setError(result.error);
    else if (result?.saved) toast.success(successMessage(result.saved));
  }
  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!isPaidDate(paidOn, bangkokToday())) { setError(PAID_DATE_RULE); return; }
    if (file && !isEvidenceFile(file)) { setError(EVIDENCE_RULE); return; }
    setError("");
    startTransition(async () => {
      try { await save(); } catch (cause) {
        if (cause && typeof cause === "object" && "digest" in cause) throw cause; // Next's redirect to the login page
        setError("บันทึกไม่สำเร็จ กรุณาตรวจอินเทอร์เน็ตแล้วลองใหม่");
      }
    });
  }

  return <Panel className="mt-4 [&_h2]:mb-0">
    <div className="mb-3 flex flex-wrap items-center gap-2"><h2>จ่ายเงินแล้วหรือยัง</h2><Status tone="waiting">รอจ่าย</Status></div>
    <form onSubmit={onSubmit} noValidate className="grid gap-3">
      <div className="grid grid-cols-2 gap-3 max-[480px]:grid-cols-1">
        <Field><FieldLabel htmlFor={`${field}-day`}>วันที่จ่าย</FieldLabel>
          <Input id={`${field}-day`} type="date" max={today} value={paidOn} disabled={isPending} onChange={event => setPaidOn(event.target.value)} /></Field>
        {canAttach && <Field><FieldLabel htmlFor={`${field}-slip`}>สลิป (ถ้ามี)</FieldLabel>
          <Input key={fileKey} id={`${field}-slip`} type="file" accept={EVIDENCE_ACCEPT} disabled={isPending} onChange={event => setFile(event.target.files?.[0] ?? null)} /></Field>}
      </div>
      {error && <p role="alert" className={`${formErrorClass} m-0 text-sm`}>{error}</p>}
      <div><button type="submit" className={primaryActionClass} disabled={isPending}>{isPending ? "กำลังบันทึก…" : "บันทึกว่าจ่ายแล้ว"}</button></div>
    </form>
  </Panel>;
}
