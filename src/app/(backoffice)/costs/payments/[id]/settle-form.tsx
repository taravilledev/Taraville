"use client";

import { useState, useTransition, type FormEvent } from "react";
import { toast } from "sonner";
import { successMessage } from "@/lib/action-feedback";
import { bangkokToday, isPaidDate, PAID_DATE_RULE } from "@/lib/stock/payment-input";
import { primaryActionClass } from "@/components/action-link-styles";
import { formErrorClass } from "@/components/form-feedback";
import { Input } from "@/components/ui/input";
import { FilePicker } from "../../../stock/file-picker";
import { EVIDENCE_RULE, isEvidenceFile, uploadEvidence } from "../../../stock/upload-evidence";
import { attachPaymentFile, settlePayment } from "../../actions";

/** On a payment recorded as waiting: the day it was paid, and the slip if there is one. It leaves the page once the payment is settled. */
export function SettleForm({ id, today, canAttach }: { id: string; today: string; canAttach: boolean }) {
  const label = "grid min-w-0 content-start gap-1 text-sm font-medium";
  const [paidOn, setPaidOn] = useState(today);
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [isPending, startTransition] = useTransition();

  async function save() {
    // The slip goes first: this form is gone once the payment is settled, and its error message with it.
    if (file) {
      const path = await uploadEvidence(id, "payment", file);
      const attached = path ? await attachPaymentFile({ id, path, requestId: crypto.randomUUID() }) : null;
      if (!attached || attached.error) { setError("แนบสลิปไม่สำเร็จ จึงยังไม่ได้บันทึกว่าจ่ายแล้ว กรุณาลองใหม่"); return; }
      setFile(null);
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

  return <form onSubmit={onSubmit} noValidate className="grid gap-3">
      <div className="grid grid-cols-2 gap-3 max-[480px]:grid-cols-1">
        <label className={label}>วันที่จ่าย
          <Input type="date" max={today} value={paidOn} disabled={isPending} onChange={event => setPaidOn(event.target.value)} /></label>
        {canAttach && <div className={label}><span aria-hidden="true">สลิป (ถ้ามี)</span>
          <FilePicker name="สลิป (ถ้ามี)" file={file} onPick={setFile} disabled={isPending} /></div>}
      </div>
      {error && <p role="alert" className={`${formErrorClass} m-0 text-sm`}>{error}</p>}
      <div><button type="submit" className={primaryActionClass} disabled={isPending}>{isPending ? "กำลังบันทึก…" : "บันทึกว่าจ่ายแล้ว"}</button></div>
    </form>;
}
