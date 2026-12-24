"use client";

import { useEffect, useId, useRef, useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { Ban } from "lucide-react";
import { toast } from "sonner";
import { successMessage } from "@/lib/action-feedback";
import { noticeClass } from "@/components/notice";
import { destructiveActionClass, primaryActionClass, secondaryActionClass } from "@/components/action-link-styles";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import type { ReversalState } from "@/lib/stock/reversal";
import { cn } from "@/lib/utils";

/** Cancelling a recorded document: the button opens, in place, what will happen and a required reason. The action redirects on success or says it is `saved`. When issue slips block it, they are listed with the way to the first one. */
export function ReverseForm({ id, subject, effects, action, isOpenAtFirst = false }: {
  id: string; subject: string; effects: ReactNode[]; isOpenAtFirst?: boolean; action: (input: { id: string; reason: string; requestId: string }) => Promise<ReversalState>;
}) {
  const field = useId();
  const [open, setOpen] = useState(isOpenAtFirst);
  const [reason, setReason] = useState("");
  const [state, setState] = useState<ReversalState | null>(null);
  const [isPending, startTransition] = useTransition();
  const blockers = state?.dependents ?? [];
  // The panel can open below the fold of a dialog; its buttons must be in view, above the sticky footer.
  const buttons = useRef<HTMLDivElement>(null);
  useEffect(() => { if (open) buttons.current?.scrollIntoView({ block: "nearest" }); }, [open, state]);

  function submit() {
    setState(null);
    startTransition(async () => {
      try {
        const result = await action({ id, reason, requestId: crypto.randomUUID() });
        setState(result);
        if (result?.saved) toast.success(successMessage(result.saved));
      } catch (cause) {
        if (cause && typeof cause === "object" && "digest" in cause) throw cause; // Next's redirect
        setState({ error: "ยกเลิกไม่สำเร็จ กรุณาตรวจอินเทอร์เน็ตแล้วลองใหม่" });
      }
    });
  }
  const back = <button type="button" className={secondaryActionClass} disabled={isPending} onClick={() => { setOpen(false); setState(null); setReason(""); }}>ไม่ยกเลิก</button>;

  if (!open) return <button type="button" className={cn(secondaryActionClass, "no-print gap-2 border-line-strong bg-card text-destructive")} onClick={() => setOpen(true)}>
    <Ban className="size-4 shrink-0" aria-hidden="true" />ยกเลิกรายการนี้</button>;
  return <div className="no-print grid max-w-xl gap-3 text-sm">
    <div><h3 className="m-0 text-md font-semibold">ยกเลิกรายการนี้?</h3><p className="m-0 mt-1 font-semibold [overflow-wrap:anywhere]">{subject}</p></div>
    {blockers.length > 0 ? <>
      <p role="alert" className={`${noticeClass} m-0`}>ของถูกเบิกออกจากคลังไปแล้ว ต้องยกเลิกใบเบิก{blockers.length > 1 ? ` ${blockers.length} ใบนี้` : ""}ก่อน</p>
      <ul className="m-0 grid list-none gap-2 p-0">{blockers.map(slip => <li key={slip.id} className="rounded-sm border px-3 py-2">
        <strong className="font-semibold">{slip.number}</strong>{slip.items?.map(item => <span key={item} className="block">{item}</span>)}{slip.detail && <span className="block text-foreground/75">{slip.detail}</span>}</li>)}</ul>
      <div ref={buttons} className="flex scroll-mb-28 flex-wrap gap-2"><Link className={primaryActionClass} prefetch={false} href={state?.startHref ?? `/stock/slips/${blockers[0].id}`}>ไปที่ใบเบิก</Link>{back}</div>
    </> : <>
      <ul className="m-0 list-disc pl-5">{effects.map((effect, index) => <li key={index}>{effect}</li>)}</ul>
      <Field><FieldLabel htmlFor={field}>เหตุผล *</FieldLabel>
        <Input id={field} value={reason} maxLength={500} autoFocus disabled={isPending} onChange={event => setReason(event.target.value)} /></Field>
      {state?.error && <p role="alert" className={`${noticeClass} m-0`}>{state.error}</p>}
      <div ref={buttons} className="flex scroll-mb-28 flex-wrap gap-2">
        <button type="button" className={destructiveActionClass} disabled={isPending || !reason.trim()} onClick={submit}>{isPending ? "กำลังยกเลิก…" : "ยืนยันยกเลิก"}</button>{back}
      </div>
    </>}
  </div>;
}
