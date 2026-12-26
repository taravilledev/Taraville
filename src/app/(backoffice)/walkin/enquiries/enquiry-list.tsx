"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { PhoneIcon } from "lucide-react";
import { useConfirm } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { Status } from "@/components/status";
import { enquiryAbilities, type Enquiry } from "@/lib/walkin/enquiry";
import { daysSince, shortDay } from "@/lib/walkin/lead-list";
import type { Staff } from "@/lib/walkin/models";
import { claimEnquiry, closeEnquiryAsDuplicate, deleteEnquiry, reassignEnquiry, type RowResult } from "./actions";
import { ConvertDialog } from "./convert-dialog";
import { enquiryPill } from "./enquiry-pill";

type Confirm = ReturnType<typeof useConfirm>["confirm"];
type CardProps = { enquiry: Enquiry; staff: Staff; handlers: Staff[]; confirm: Confirm; onConvert: (id: string) => void };

function EnquiryCard({ enquiry, staff, handlers, confirm, onConvert }: CardProps) {
  const [isPending, start] = useTransition();
  const [error, setError] = useState("");
  const [assignee, setAssignee] = useState("");
  const can = enquiryAbilities(enquiry, staff);
  const isOpen = enquiry.status === "new" || enquiry.status === "claimed";
  // The server action re-renders the list (also after a stale refusal); the refusal text is shown here beside the row's newer state.
  const run = (call: () => Promise<RowResult>) => start(async () => { setError((await call()).error ?? ""); });
  const closeAsDuplicate = async () => {
    if (!enquiry.duplicate) return;
    const leadId = enquiry.duplicate.lead_id;
    if (await confirm({ title: "ปิดเป็นเรื่องซ้ำ?", description: `เรื่องนี้จะถูกปิดและผูกกับ Lead เดิมของ ${enquiry.duplicate.name} ไม่สร้าง Lead ใหม่`, cancelLabel: "ยกเลิก", confirmLabel: "ปิดเป็นเรื่องซ้ำ", isDestructive: false })) {
      run(() => closeEnquiryAsDuplicate(enquiry.id, enquiry.version, leadId));
    }
  };
  const remove = async () => {
    if (await confirm({ title: "ลบเรื่องนี้?", description: "ลบแล้วกู้คืนไม่ได้ ข้อมูลของผู้ติดต่อรายนี้จะหายจากระบบทั้งหมด ใช้เมื่อไม่ใช่ลูกค้าหรือเป็นสแปมเท่านั้น", cancelLabel: "ยกเลิก", confirmLabel: "ลบถาวร" })) {
      run(() => deleteEnquiry(enquiry.id, enquiry.version));
    }
  };
  const pill = enquiryPill(enquiry, daysSince(enquiry.submitted_at));
  const time = new Date(enquiry.submitted_at).toLocaleTimeString("th-TH", { timeZone: "Asia/Bangkok", hour: "2-digit", minute: "2-digit" });
  const hint = !isOpen ? (enquiry.lead_id ? "เรื่องนี้ปิดแล้ว ดูต่อได้ที่หน้า Lead" : "เรื่องนี้ปิดแล้ว") : enquiry.status === "claimed" ? (can.canConvert ? "คุยกับลูกค้าแล้วค่อยสร้างเป็น Lead" : "") : "กดรับเรื่องก่อนโทร คนอื่นจะได้ไม่โทรซ้ำ";
  return <article className="grid gap-4 rounded-lg border bg-card p-6 max-[640px]:p-4" data-testid="enquiry-card">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div className="min-w-0">
        <h2 className="m-0 text-xl font-bold [overflow-wrap:anywhere]">{enquiry.full_name}</h2>
        <p className="m-0 text-sm text-muted-foreground">ส่งมา <time dateTime={enquiry.submitted_at}>{shortDay(enquiry.submitted_at)} เวลา {time}</time></p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {enquiry.status === "claimed" && enquiry.is_stale && <Status tone="waiting">ค้างนาน</Status>}
        <Status tone={pill.tone}>{pill.text}</Status>
      </div>
    </div>
    <p className="m-0 rounded-lg bg-accent px-4 py-3 whitespace-pre-wrap [overflow-wrap:anywhere]">{enquiry.message || "ไม่มีข้อความ"}</p>
    <dl className="m-0 grid grid-cols-[repeat(auto-fit,minmax(10rem,1fr))] gap-3 [&_dd]:m-0 [&_dd]:[overflow-wrap:anywhere] [&_dt]:text-sm [&_dt]:text-muted-foreground">
      <div><dt>เบอร์โทร</dt><dd className="text-base font-bold tabular-nums"><a href={`tel:${enquiry.phone}`} className="inline-flex min-h-(--tap-min) items-center text-primary">{enquiry.phone}</a></dd></div>
      <div><dt>LINE</dt><dd>{enquiry.line_id || "ไม่ได้ระบุ"}</dd></div>
      <div><dt>แบบบ้านที่สนใจ</dt><dd>{enquiry.model_code || "ไม่ได้ระบุ"}</dd></div>
    </dl>
    {enquiry.duplicate && <p className="m-0 rounded-md bg-warn-tint px-3 py-2 text-sm text-warn-ink" role="note">
      <Link href={`/leads/${enquiry.duplicate.lead_id}`} prefetch={false} className="text-warn-ink underline">เบอร์นี้ตรงกับ Lead เดิม: {enquiry.duplicate.name} · ผู้ดูแล {enquiry.duplicate.owner_name}</Link>
    </p>}
    {enquiry.lead_id && !isOpen && <Link href={`/leads/${enquiry.lead_id}`} prefetch={false} className="inline-flex min-h-(--tap-min) items-center justify-self-start text-sm text-primary">เปิด Lead</Link>}
    {error && <p className="m-0 text-sm text-danger-ink" role="alert">{error}</p>}
    <div className="grid gap-3 border-t pt-4">
      {(can.canClaim || can.canConvert || can.canCloseDuplicate || can.canReassign || can.canDelete) && <div className="flex flex-wrap items-center gap-2 max-[640px]:[&>button]:flex-1">
        {can.canClaim && <Button type="button" disabled={isPending} onClick={() => run(() => claimEnquiry(enquiry.id, enquiry.version))}><PhoneIcon aria-hidden="true" />รับเรื่องนี้</Button>}
        {can.canConvert && <Button type="button" variant={can.canClaim ? "secondary" : "default"} disabled={isPending} onClick={() => onConvert(enquiry.id)}>สร้างเป็น Lead</Button>}
        {can.canCloseDuplicate && <Button type="button" variant="secondary" disabled={isPending} onClick={closeAsDuplicate}>ปิดเป็นเรื่องซ้ำ</Button>}
        {can.canReassign && <div className="flex flex-wrap items-center gap-2 max-[640px]:w-full">
          <NativeSelect aria-label="มอบให้" wrapperClassName="w-44 max-[640px]:flex-1" value={assignee} onChange={event => setAssignee(event.target.value)} disabled={isPending}>
            <option value="">มอบให้…</option>
            {handlers.map(person => <option key={person.id} value={person.id} disabled={person.id === enquiry.handler_id}>{person.full_name}{person.role === "executive" ? " (ผู้บริหาร)" : ""}</option>)}
          </NativeSelect>
          {assignee && <Button type="button" variant="secondary" disabled={isPending} onClick={() => run(() => reassignEnquiry(enquiry.id, enquiry.version, assignee))}>มอบ</Button>}
        </div>}
        {can.canDelete && <Button type="button" variant="ghost" className="ms-auto text-danger-ink" disabled={isPending} onClick={remove}>ลบ (ไม่ใช่ลูกค้า/สแปม)</Button>}
      </div>}
      {!isOpen && enquiry.handler_name && <p className="m-0 text-sm">คุณ {enquiry.handler_name} รับแล้ว</p>}
      {hint && <p className="m-0 text-sm text-muted-foreground">{hint}</p>}
    </div>
  </article>;
}

export function EnquiryList({ items, picked, staff, handlers, owners, requestIds }: {
  items: Enquiry[]; picked: Enquiry; staff: Staff; handlers: Staff[]; owners: Staff[]; requestIds: Record<string, string>;
}) {
  const router = useRouter();
  const { confirm, confirmDialog } = useConfirm();
  const [converting, setConverting] = useState<string | null>(null);
  const target = items.find(item => item.id === converting);
  return <>
    <EnquiryCard key={picked.id} enquiry={picked} staff={staff} handlers={handlers} confirm={confirm} onConvert={setConverting} />
    {confirmDialog}
    {target && <ConvertDialog key={`convert-${target.id}`} enquiry={target} requestId={requestIds[target.id]} staff={staff} owners={owners}
      onClose={() => { setConverting(null); router.refresh(); }} />}
  </>;
}
