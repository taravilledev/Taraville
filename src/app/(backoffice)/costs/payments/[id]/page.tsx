import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireStockStaff } from "@/lib/supabase/staff";
import { stockAccess } from "@/lib/stock/access";
import { signedMoney } from "@/lib/stock/bill-labels";
import { PageSkeleton } from "@/app/(backoffice)/walkin/page-skeleton";
import { AppShell } from "@/app/(backoffice)/walkin/app-shell";
import { ForbiddenNotice } from "@/components/forbidden-notice";
import { pageHeaderClass } from "@/components/page-header";
import { Panel } from "@/components/panel";
import { PaymentDetail, readPayment, recordedText } from "./payment-detail";

export const metadata = { title: "รายการจ่าย · ค่าใช้จ่ายก่อสร้าง · Taraville Group", robots: { index: false, follow: false } };
export default function PaymentPage({ params }: { params: Promise<{ id: string }> }) {
  return <Suspense fallback={<PageSkeleton />}><Payment params={params} /></Suspense>;
}

async function Payment({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, staff } = await requireStockStaff();
  const access = await stockAccess(supabase);
  if (!access?.view || !access.cost_view) return <AppShell staff={staff}>
    <ForbiddenNotice need="ดูรายการจ่ายได้เฉพาะผู้ที่ได้รับสิทธิ์ “ดูต้นทุนและยอดเงินในบิลซื้อ”" ask="ขอให้ผู้บริหารตั้งสิทธิ์ให้" backHref="/dashboard" backLabel="กลับหน้าหลัก" />
  </AppShell>;
  const payment = await readPayment(supabase, id);
  if (!payment) notFound();
  return <AppShell staff={staff}>
    <Link href={`/costs?project=${payment.project_id}`} prefetch={false}>ค่าใช้จ่ายของ {payment.site_name ?? payment.project_code}</Link>
    <div className={`${pageHeaderClass} mt-2`}>
      <div><h1 className="[overflow-wrap:anywhere]">จ่าย {payment.payee}</h1><p>{recordedText(payment)}</p></div>
      <p className="text-title/[1.3] font-bold text-foreground! tabular-nums">{signedMoney(payment.net_cents)} <span className="text-md font-normal">บาท</span></p>
    </div>
    <Panel className="mt-4 flex flex-col gap-4 p-5"><PaymentDetail payment={payment} /></Panel>
  </AppShell>;
}
