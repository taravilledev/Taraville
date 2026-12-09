import { Suspense } from "react";
import Link from "next/link";
import { randomUUID } from "node:crypto";
import { requireStockStaff } from "@/lib/supabase/staff";
import { stockAccess } from "@/lib/stock/access";
import { stockBills } from "@/lib/stock/bills";
import { PageSkeleton } from "@/app/(backoffice)/walkin/page-skeleton";
import { AppShell } from "@/app/(backoffice)/walkin/app-shell";
import { ForbiddenNotice } from "@/components/forbidden-notice";
import { pageHeaderClass } from "@/components/page-header";
import { Panel } from "@/components/panel";
import { noticeClass } from "@/components/notice";
import { textActionClass } from "@/components/action-link-styles";
import { saveBillDraft } from "../actions";
import { BillEditor } from "../bill-editor";
import { canUseBills, editorSetup } from "../setup";
import { currentMonth } from "@/lib/walkin/monthly-report";

export const metadata = { title: "บันทึกบิลซื้อ · สต็อก · Taraville Group", robots: { index: false, follow: false } };
export default function NewBillPage() {
  return <Suspense fallback={<PageSkeleton />}><NewBill /></Suspense>;
}

async function NewBill() {
  const session = await requireStockStaff();
  const { supabase, staff } = session;
  const access = await stockAccess(supabase);
  if (!access || !canUseBills(access)) return <AppShell staff={staff}>
    <ForbiddenNotice need="ดูบิลซื้อได้เฉพาะผู้ที่ได้รับสิทธิ์งานสต็อก" ask="ต้องมีสิทธิ์ “ทำและยืนยันบิลซื้อ” และ “ดูต้นทุนและยอดเงินในบิลซื้อ” · ขอให้ผู้บริหารตั้งสิทธิ์ให้" backHref="/stock" backLabel="กลับหน้าสต็อก" />
  </AppShell>;
  const [setup, list] = await Promise.all([editorSetup(session, access), stockBills(supabase, { month: `${currentMonth()}-01` })]);
  const back = <Link className={textActionClass} href="/stock/bills" prefetch={false}>← บิลซื้อ</Link>;
  if (list && !list.opening_confirmed) return <AppShell staff={staff}>{back}
    <Panel className="mt-4"><h1>บันทึกบิลซื้อ</h1><p className={noticeClass}>ยังบันทึกบิลซื้อไม่ได้ · รอผู้บริหารยืนยันยอดยกมาก่อน</p></Panel></AppShell>;
  return <AppShell staff={staff}>
    {back}
    <div className={`${pageHeaderClass} mt-2`}><div><h1>บันทึกบิลซื้อ</h1><p>บันทึกเป็นร่างก่อน แล้วตรวจและยืนยันเมื่อพร้อม</p></div></div>
    <Panel className="mt-6">
      <BillEditor setup={setup} remove={null} confirm={null}
        bill={{ id: null, header: { supplierId: "", billNo: "", billDate: "", vatMode: "", invoiceVat: "" }, lines: [], totals: null }}
        save={saveBillDraft.bind(null, { id: null, version: null, requestId: randomUUID() })} />
    </Panel>
    <Panel className="mt-4"><h2>รูปบิล</h2><p className="m-0 text-sm text-muted-foreground">บันทึกร่างก่อน แล้วจึงแนบรูปบิลได้</p></Panel>
  </AppShell>;
}
