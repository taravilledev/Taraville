"use client";

import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import { nativeDialogBodyClass, nativeDialogClass, nativeDialogHeaderClass } from "@/components/native-dialog-styles";
import type { Enquiry } from "@/lib/walkin/enquiry";
import type { Staff } from "@/lib/walkin/models";
import { ActionForm } from "../action-form";
import { ContactFields } from "../contact-fields";
import { convertEnquiry } from "./actions";

// Mounted only while an enquiry is being converted, so the form is fresh each time it opens.
// The request id comes from the server render (one per row); a retry or a double click replays the same Lead instead of creating two.
export function ConvertDialog({ enquiry, requestId, staff, owners, onClose }: {
  enquiry: Enquiry; requestId: string; staff: Staff; owners: Staff[]; onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  const action = convertEnquiry.bind(null, { id: enquiry.id, version: enquiry.version, requestId });
  const hasOwners = staff.role !== "executive" || owners.length > 0;
  return <dialog ref={dialog} aria-labelledby="convert-title" onClose={onClose} className={nativeDialogClass}
    onClick={event => { if (event.target === event.currentTarget) event.currentTarget.close(); }}>
    <div className={nativeDialogHeaderClass}>
      <h2 id="convert-title">สร้างเป็น Lead · {enquiry.full_name}</h2>
      <button type="button" aria-label="ปิด" onClick={() => dialog.current?.close()} className="grid size-(--tap-min) cursor-pointer place-items-center rounded-sm border-0 bg-transparent hover:bg-muted"><X size={20} aria-hidden /></button>
    </div>
    <div className={nativeDialogBodyClass}>
      <p className="mt-0 text-sm text-muted-foreground">ชื่อที่ลูกค้ากรอกคือ “{enquiry.full_name}” แก้แยกเป็นคำนำหน้า ชื่อ และนามสกุลได้ก่อนบันทึก</p>
      {hasOwners ? <ActionForm action={action} label="สร้างเป็น Lead" pendingLabel="กำลังสร้าง…" secondaryAction={{ label: "ยกเลิก", onClick: () => dialog.current?.close() }}>
        <div className="[&>section]:mb-0 [&>section]:border-0 [&>section]:p-0">
          <ContactFields defaults={{ first_name: enquiry.full_name, phone: enquiry.phone, line_id: enquiry.line_id }} staff={staff} owners={owners} />
        </div>
      </ActionForm> : <p role="note" className="text-sm">ยังไม่มีบัญชีพนักงานขายที่ใช้งานได้ สร้าง Lead ไม่ได้จนกว่าจะมีผู้ดูแล</p>}
    </div>
  </dialog>;
}
