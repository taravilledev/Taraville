"use client";

import { useId, useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { successMessage } from "@/lib/action-feedback";
import { noticeClass } from "@/components/notice";
import { destructiveActionClass, secondaryActionClass, textActionClass } from "@/components/action-link-styles";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import type { ReversalState } from "@/lib/stock/reversal";

/** "กลับรายการ…" opens a panel with the explanation and a required reason; confirming calls the server action, which redirects on success or says it is `saved`. */
export function ReverseForm({ id, title, action, children }: {
  id: string; title: string; children: ReactNode; action: (input: { id: string; reason: string; requestId: string }) => Promise<ReversalState>;
}) {
  const field = useId();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [state, setState] = useState<ReversalState | null>(null);
  const [isPending, startTransition] = useTransition();

  function submit() {
    setState(null);
    startTransition(async () => {
      const result = await action({ id, reason, requestId: crypto.randomUUID() });
      setState(result);
      if (result?.saved) toast.success(successMessage(result.saved));
    });
  }

  if (!open) return <button type="button" className={`${secondaryActionClass} no-print`} onClick={() => setOpen(true)}>กลับรายการ…</button>;
  return <div className="no-print mt-4 flex max-w-xl flex-col gap-3 rounded-sm bg-accent p-3">
    <h2 className="m-0">{title}</h2>
    {children}
    <Field><FieldLabel htmlFor={field}>เหตุผล *</FieldLabel>
      <Input id={field} value={reason} maxLength={500} disabled={isPending} onChange={event => setReason(event.target.value)} /></Field>
    {state?.error && <div role="alert" className={noticeClass}>
      <p className="m-0">{state.error}</p>
      {state.dependents && state.dependents.length > 0 && <ul className="m-0 mt-2 list-none p-0">
        {state.dependents.map(slip => <li key={slip.id}><Link className={textActionClass} prefetch={false} href={`/stock/slips/${slip.id}`}>{slip.number}</Link></li>)}
      </ul>}
    </div>}
    <div className="flex flex-wrap gap-2">
      <button type="button" className={secondaryActionClass} disabled={isPending} onClick={() => { setOpen(false); setState(null); setReason(""); }}>ไม่ทำ</button>
      <button type="button" className={destructiveActionClass} disabled={isPending || !reason.trim()} onClick={submit}>{isPending ? "กำลังดำเนินการ…" : "ยืนยันกลับรายการ"}</button>
    </div>
  </div>;
}
