import { Suspense } from "react";
import { requireStockStaff } from "@/lib/supabase/staff";
import { skeletonBlockClass, skeletonCardClass, skeletonClass } from "@/components/page-skeleton-styles";
import { signedMoney } from "@/lib/stock/bill-labels";
import { PaymentDetail, readPayment, recordedText } from "../../../payments/[id]/payment-detail";
import { RouteDialog } from "./route-dialog";

export default function PaymentModal({ params }: { params: Promise<{ id: string }> }) {
  return <RouteDialog title="รายละเอียดการจ่าย">
    <Suspense fallback={<div className={skeletonClass} role="status"><span className="sr-only">กำลังโหลด…</span>
      <div className={`${skeletonBlockClass} ${skeletonCardClass}`} /></div>}><Payment params={params} /></Suspense>
  </RouteDialog>;
}

async function Payment({ params }: { params: Promise<{ id: string }> }) {
  const { supabase } = await requireStockStaff();
  const payment = await readPayment(supabase, (await params).id);
  if (!payment) return <p className="m-0">เปิดรายการนี้ไม่ได้ อาจไม่มีรายการนี้แล้ว หรือสิทธิ์ดูต้นทุนของคุณเปลี่ยนไป</p>;
  return <>
    <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
      <p className="m-0 text-lg font-bold [overflow-wrap:anywhere]">{payment.payee}</p>
      <p className="m-0 text-title/[1.3] font-bold tabular-nums">{signedMoney(payment.net_cents)} <span className="text-md font-normal">บาท</span></p>
    </div>
    <p className="m-0 mt-1 text-sm text-foreground/75">{recordedText(payment)}</p>
    <PaymentDetail payment={payment} />
  </>;
}
