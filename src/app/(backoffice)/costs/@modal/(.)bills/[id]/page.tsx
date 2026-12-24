import { Suspense } from "react";
import Link from "next/link";
import { requireStockStaff } from "@/lib/supabase/staff";
import { skeletonBlockClass, skeletonCardClass, skeletonClass } from "@/components/page-skeleton-styles";
import { BillDetail, billHeading, readBill } from "../../../../stock/bills/[id]/bill-detail";
import { RouteDialog } from "../../../route-dialog";

type Bill = ReturnType<typeof load>;
async function load(params: Promise<{ id: string }>) {
  const { supabase } = await requireStockStaff();
  return readBill(supabase, (await params).id);
}

export default function BillModal({ params }: { params: Promise<{ id: string }> }) {
  const bill = load(params);
  return <RouteDialog title={<Suspense fallback="รายละเอียดบิลซื้อ"><Title bill={bill} /></Suspense>}>
    <Suspense fallback={<div className={skeletonClass} role="status"><span className="sr-only">กำลังโหลด…</span>
      <div className={`${skeletonBlockClass} ${skeletonCardClass}`} /></div>}><Content bill={bill} /></Suspense>
  </RouteDialog>;
}

async function Title({ bill }: { bill: Bill }) {
  const found = await bill;
  return found ? <span className="flex flex-wrap items-center gap-3">รายละเอียดบิลซื้อ {billHeading(found)}</span> : "รายละเอียดบิลซื้อ";
}

async function Content({ bill }: { bill: Bill }) {
  const found = await bill;
  if (!found) return <p className="m-0">เปิดบิลนี้ไม่ได้ อาจไม่มีบิลนี้แล้ว หรือสิทธิ์ดูบิลซื้อของคุณเปลี่ยนไป</p>;
  if (found.state === "draft") return <p className="m-0">บิลนี้ยังเป็นร่าง <Link href={`/stock/bills/${found.id}`} prefetch={false}>เปิดหน้าบิลเพื่อตรวจและยืนยัน</Link></p>;
  return <BillDetail bill={found} isDialog />;
}
