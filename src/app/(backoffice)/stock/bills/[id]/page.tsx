import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { requireStockStaff } from "@/lib/supabase/staff";
import { stockAccess } from "@/lib/stock/access";
import { stockBill } from "@/lib/stock/bills";
import { signedMoney } from "@/lib/stock/bill-labels";
import { PageSkeleton } from "@/app/(backoffice)/walkin/page-skeleton";
import { AppShell } from "@/app/(backoffice)/walkin/app-shell";
import { ForbiddenNotice } from "@/components/forbidden-notice";
import { pageHeaderClass } from "@/components/page-header";
import { Panel } from "@/components/panel";
import { noticeClass } from "@/components/notice";
import { primaryActionClass, secondaryActionClass } from "@/components/action-link-styles";
import { confirmBill, deleteBillDraft, saveBillDraft } from "../actions";
import { BillEditor } from "../bill-editor";
import { canUseBills, editorBill, editorSetup } from "../setup";
import { BillDetail, BillPhotos, billStatus } from "./bill-detail";
import { BackLink } from "@/components/back-link";

export const metadata = { title: "บิลซื้อ · Taraville Group", robots: { index: false, follow: false } };
type Props = { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };
export default function BillPage(props: Props) {
  return <Suspense fallback={<PageSkeleton />}><BillContent {...props} /></Suspense>;
}

async function BillContent({ params, searchParams }: Props) {
  const { id } = await params;
  const { photo, cancel } = await searchParams;
  const session = await requireStockStaff();
  const { supabase, staff } = session;
  const access = await stockAccess(supabase);
  if (!access || !canUseBills(access)) return <AppShell staff={staff}>
    <ForbiddenNotice need="ดูบิลซื้อได้เฉพาะผู้ที่ได้รับสิทธิ์งานสต็อก" ask="ต้องมีสิทธิ์ “ทำและยืนยันบิลซื้อ” และ “ดูต้นทุนและยอดเงินในบิลซื้อ” · ขอให้ผู้บริหารตั้งสิทธิ์ให้" backHref="/dashboard" backLabel="กลับหน้าหลัก" />
  </AppShell>;
  if (!z.uuid().safeParse(id).success) notFound();
  const bill = await stockBill(supabase, id);
  if (!bill) notFound();
  const draft = bill.state === "draft";
  const setup = draft ? { ...(await editorSetup(session, access)), cutoverDate: bill.cutover_date } : null;
  return <AppShell staff={staff} wide={!draft}>
    <BackLink href="/stock/bills">บิลซื้อ</BackLink>
    <div className={`${pageHeaderClass} mt-2`}>
      <div><h1>{bill.number ?? "บิลซื้อ (ร่าง)"}</h1><p>{bill.supplier_name ?? "ยังไม่เลือกผู้ขาย"}</p></div>
      <div className="grid justify-items-end gap-1">{billStatus(bill)}
        {!draft && bill.totals && <p className="text-title/[1.3] font-bold text-foreground! tabular-nums">{signedMoney(bill.totals.total_cents)} <span className="text-md font-normal">บาท</span></p>}</div>
    </div>
    {setup ? <>
      <p className={`${noticeClass} mt-4`}>บิลนี้ยังเป็นร่าง ของยังไม่เข้าคลัง และยอดยังไม่ขึ้นในค่าใช้จ่าย จนกว่าจะกด “ตรวจก่อนยืนยัน” แล้วยืนยันบิล</p>
      {photo === "failed" && <p role="alert" className={`${noticeClass} mt-3`}>บันทึกร่างแล้ว แต่แนบรูปบิลไม่สำเร็จ แนบอีกครั้งได้ที่ “รูปบิล” ด้านล่าง</p>}
      <Panel className="mt-4"><BillEditor setup={setup} bill={editorBill(bill)}
        save={saveBillDraft.bind(null, { id: bill.id, version: bill.version, requestId: randomUUID() })}
        remove={deleteBillDraft.bind(null, { id: bill.id, version: bill.version, requestId: randomUUID() })}
        confirm={confirmBill.bind(null, { id: bill.id, version: bill.version, requestId: randomUUID() })} /></Panel>
      <Panel className="mt-4"><BillPhotos bill={bill} /></Panel>
    </> : <>
      <Panel className="mt-4 flex flex-col gap-4 p-5"><BillDetail bill={bill} isCancelling={cancel === "1"} /></Panel>
      <div className="mt-4 flex flex-wrap gap-2">
        {!bill.reversed_at && <Link className={primaryActionClass} href="/stock/bills/new" prefetch={false}>บันทึกบิลถัดไป</Link>}
        <Link className={secondaryActionClass} href="/stock/bills" prefetch={false}>ไปที่รายการบิล</Link>
      </div>
    </>}
  </AppShell>;
}
