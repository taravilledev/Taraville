import { Suspense } from "react";
import { requireStockStaff } from "@/lib/supabase/staff";
import { skeletonBlockClass, skeletonCardClass, skeletonClass } from "@/components/page-skeleton-styles";
import { PaymentDetail, readPayment } from "../../../payments/[id]/payment-detail";
import { RouteDialog } from "../../../route-dialog";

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
  return <PaymentDetail payment={payment} isDialog />;
}
