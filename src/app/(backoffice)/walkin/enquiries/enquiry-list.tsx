"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useConfirm } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { Status } from "@/components/status";
import { formCardClass } from "@/components/form-card";
import { enquiryAbilities, formatEnquiryTime, type Enquiry } from "@/lib/walkin/enquiry";
import type { Staff } from "@/lib/walkin/models";
import { claimEnquiry, closeEnquiryAsDuplicate, deleteEnquiry, reassignEnquiry, type RowResult } from "./actions";
import { ConvertDialog } from "./convert-dialog";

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
  return <li className={`${formCardClass} mb-0 grid gap-3`} data-testid="enquiry-card">
    <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
      <time dateTime={enquiry.submitted_at}>{formatEnquiryTime(enquiry.submitted_at)}</time>
      {enquiry.status === "new" && <Status tone="progress">ใหม่</Status>}
      {isOpen && enquiry.is_stale && <Status tone="waiting">ค้างนาน</Status>}
      {enquiry.status === "converted" && <Status tone="success">สร้างเป็น Lead แล้ว</Status>}
      {enquiry.status === "duplicate" && <Status tone="inactive">ปิดเป็นเรื่องซ้ำ</Status>}
    </div>
    <div className="min-w-0">
      <h2 className="m-0 text-lg font-bold [overflow-wrap:anywhere]">{enquiry.full_name}</h2>
      <dl className="mt-2 mb-0 grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm [&_dt]:font-semibold [&_dt]:text-muted-foreground [&_dd]:m-0 [&_dd]:[overflow-wrap:anywhere]">
        <dt>เบอร์โทร</dt><dd><a href={`tel:${enquiry.phone}`}>{enquiry.phone}</a></dd>
        <dt>LINE</dt><dd>{enquiry.line_id || "ไม่ได้ระบุ"}</dd>
        <dt>แบบบ้านที่สนใจ</dt><dd>{enquiry.model_code || "ไม่ได้ระบุ"}</dd>
        <dt>ข้อความ</dt><dd className="whitespace-pre-wrap">{enquiry.message || "ไม่มีข้อความ"}</dd>
      </dl>
    </div>
    <p className="m-0 text-sm">{enquiry.handler_name ? `คุณ ${enquiry.handler_name} รับแล้ว` : isOpen ? "ยังไม่มีคนรับ" : ""}</p>
    {enquiry.duplicate && <p className="m-0 rounded-md bg-warn-tint px-3 py-2 text-sm text-warn-ink" role="note">
      <Link href={`/leads/${enquiry.duplicate.lead_id}`} prefetch={false} className="text-warn-ink underline">เบอร์นี้ตรงกับ Lead เดิม: {enquiry.duplicate.name} · ผู้ดูแล {enquiry.duplicate.owner_name}</Link>
    </p>}
    {enquiry.lead_id && !isOpen && <Link href={`/leads/${enquiry.lead_id}`} prefetch={false} className="text-sm text-primary">เปิด Lead</Link>}
    {error && <p className="m-0 text-sm text-danger-ink" role="alert">{error}</p>}
    <div className="flex flex-wrap items-center gap-2 max-[640px]:[&>button]:flex-1">
      {can.canClaim && <Button type="button" disabled={isPending} onClick={() => run(() => claimEnquiry(enquiry.id, enquiry.version))}>รับเรื่อง</Button>}
      {can.canConvert && <Button type="button" disabled={isPending} onClick={() => onConvert(enquiry.id)}>สร้างเป็น Lead</Button>}
      {can.canCloseDuplicate && <Button type="button" variant="secondary" disabled={isPending} onClick={closeAsDuplicate}>ปิดเป็นเรื่องซ้ำ</Button>}
      {can.canDelete && <Button type="button" variant="secondary" disabled={isPending} onClick={remove}>ลบ (ไม่ใช่ลูกค้า/สแปม)</Button>}
    </div>
    {can.canReassign && <div className="flex flex-wrap items-center gap-2">
      <NativeSelect aria-label="มอบให้" wrapperClassName="min-w-48 max-[640px]:flex-1" value={assignee} onChange={event => setAssignee(event.target.value)} disabled={isPending}>
        <option value="">มอบให้…</option>
        {handlers.map(person => <option key={person.id} value={person.id} disabled={person.id === enquiry.handler_id}>{person.full_name}{person.role === "executive" ? " (ผู้บริหาร)" : ""}</option>)}
      </NativeSelect>
      <Button type="button" variant="secondary" disabled={isPending || !assignee} onClick={() => run(() => reassignEnquiry(enquiry.id, enquiry.version, assignee))}>มอบ</Button>
    </div>}
  </li>;
}

export function EnquiryList({ items, staff, handlers, owners, requestIds }: {
  items: Enquiry[]; staff: Staff; handlers: Staff[]; owners: Staff[]; requestIds: Record<string, string>;
}) {
  const router = useRouter();
  const { confirm, confirmDialog } = useConfirm();
  const [converting, setConverting] = useState<string | null>(null);
  const target = items.find(item => item.id === converting);
  return <>
    <ul className="m-0 grid list-none gap-4 p-0">
      {items.map(item => <EnquiryCard key={item.id} enquiry={item} staff={staff} handlers={handlers} confirm={confirm} onConvert={setConverting} />)}
    </ul>
    {confirmDialog}
    {target && <ConvertDialog key={target.id} enquiry={target} requestId={requestIds[target.id]} staff={staff} owners={owners}
      onClose={() => { setConverting(null); router.refresh(); }} />}
  </>;
}
