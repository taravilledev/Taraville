import { useId } from "react";
import Link from "next/link";
import { ActionForm } from "@/app/(backoffice)/walkin/action-form";
import { assignCase, completeCase, recordHandover } from "../../actions";
import { confirmReservation } from "../../adjustment-actions";
import { designOwed } from "@/lib/sales/finance-collection";
import { formatMoney } from "@/lib/sales/money";
import { CaseForm } from "../case-form";
import { checkRowClass } from "@/components/check-row";
import { noticeClass } from "@/components/notice";
import { idOf, type TaskData } from "./task-data";
import { Field, FieldLabel } from "@/components/ui/field";
import { NativeSelect } from "@/components/ui/native-select";
import { Input } from "@/components/ui/input";

export function EditCaseTask({ sale }: TaskData) {
  return <CaseForm sale={sale} requestId={crypto.randomUUID()} />;
}

export function ReserveTask({ sale, reservation }: TaskData) {
  const summary = reservation?.summary;
  if (!summary) return null;
  return <ActionForm action={confirmReservation.bind(null, { ...idOf(sale), summaryId: summary.id })} label="ทำสัญญาจอง">
    <p>โครงการ {summary.development} · แปลง {summary.plot} · ราคาสุทธิ {formatMoney(summary.total_cents)} บาท · ยอดจอง {formatMoney(summary.booking_cents ?? "0")} บาท{" "}
      <Link href={`/sales/documents/${summary.id}`} prefetch={false}>ดูสรุปการจอง {summary.number}</Link></p>
    <p className="text-sm text-muted-foreground">{sale.status === "draft" ? "ระบบจะออกเลขสัญญาจองและกันแปลงนี้พร้อมกัน" : "แปลงนี้กันไว้แล้ว ระบบจะออกสัญญาจองใหม่แทนฉบับเดิม"} เก็บสำเนาเอกสารลูกค้าไว้ที่บริษัท ไม่ต้องอัปโหลด</p>
    <label className={checkRowClass}><input type="checkbox" name="has_id_card" required />ได้รับสำเนาบัตรประชาชนแล้ว</label>
    <label className={checkRowClass}><input type="checkbox" name="has_house_registration" required />ได้รับสำเนาทะเบียนบ้านแล้ว</label>
    <label className={checkRowClass}><input type="checkbox" name="confirmed" required />ตรวจแปลง ราคา และยอดจองแล้ว</label>
  </ActionForm>;
}

export function AssignTask({ sale, owners }: TaskData) {
  const id = useId();
  return <ActionForm action={assignCase.bind(null, idOf(sale))} label="เปลี่ยนผู้รับผิดชอบ">
    <p className="text-sm text-muted-foreground">ไม่เปลี่ยนเจ้าของ Lead หรือเพิ่มสิทธิ์การเงินให้ผู้รับผิดชอบใหม่</p>
    <Field><FieldLabel htmlFor={`${id}-responsible_id`}>ผู้รับผิดชอบ</FieldLabel><NativeSelect id={`${id}-responsible_id`} name="responsible_id" defaultValue={sale.responsible_id}>{owners.map(owner => <option key={owner.id} value={owner.id}>{owner.full_name}</option>)}</NativeSelect></Field>
  </ActionForm>;
}

// ADR 0076, 0097: what happened at the land office (Taraville only) and at the house handover; editable until an executive closes the project.
export function RecordHandoverTask({ sale, reservation }: TaskData) {
  const id = useId();
  const isBkp = sale.brand === "BAAN_KUNAPAP";
  if (reservation && !reservation.is_finished) return <p>บ้านยังไม่เสร็จ ตั้งแปลงนี้เป็นบ้านสร้างเสร็จแล้วในหน้าโครงการและบ้าน/แปลงก่อน จึงบันทึกวันโอนและส่งมอบได้</p>;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  return <ActionForm action={recordHandover.bind(null, idOf(sale))} label={isBkp ? "บันทึกวันส่งมอบบ้าน" : "บันทึกวันโอนและส่งมอบ"}>
    <p className="text-sm text-muted-foreground">{isBkp ? "บันทึกเมื่อส่งมอบบ้านแล้ว (ไม่เกินวันนี้) แก้ไขได้จนกว่าผู้บริหารจะปิดโครงการ"
      : "บันทึกเฉพาะที่เกิดขึ้นแล้ว (ไม่เกินวันนี้) กรอกวันใดวันหนึ่งหรือทั้งสองวันก็ได้ และแก้ไขได้จนกว่าผู้บริหารจะปิดโครงการ"}</p>
    <div className="grid grid-cols-2 gap-4 max-[640px]:grid-cols-1">
      {!isBkp && <Field><FieldLabel htmlFor={`${id}-transfer_date`}>วันโอนกรรมสิทธิ์ที่สำนักงานที่ดิน</FieldLabel><Input id={`${id}-transfer_date`} type="date" name="transfer_date" defaultValue={sale.transfer_date ?? ""} max={today} /></Field>}
      <Field><FieldLabel htmlFor={`${id}-handover_date`}>วันส่งมอบบ้านให้ลูกค้า</FieldLabel><Input id={`${id}-handover_date`} type="date" name="handover_date" defaultValue={sale.handover_date ?? ""} max={today} required={isBkp} /></Field>
    </div>
  </ActionForm>;
}

export function CompleteCaseTask({ sale, finance, agreement }: TaskData) {
  const feeOwed = finance && agreement && designOwed(sale.status, finance, agreement);
  return <ActionForm action={completeCase.bind(null, idOf(sale))} label="ยืนยันปิดโครงการ" destructive>
    <p className="text-sm text-muted-foreground">ปิดหลังส่งมอบและรับเงินตามสัญญาครบแล้ว โครงการจะออกจากรายการงานที่กำลังดำเนินการ ข้อมูลยังเปิดดูได้ แต่เปิดกลับจากระบบไม่ได้ และจะแก้วันส่งมอบไม่ได้อีก</p>
    {feeOwed && <p className={noticeClass}><strong>ค่าออกแบบยังค้าง {formatMoney(feeOwed)} บาท</strong> ปิดแล้วยังรับค่าออกแบบต่อได้</p>}
    <label className={checkRowClass}><input type="checkbox" name="confirmed" required />ยืนยันปิดโครงการ {sale.code}</label>
  </ActionForm>;
}
