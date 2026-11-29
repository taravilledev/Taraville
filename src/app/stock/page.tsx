import { Suspense } from "react";
import Link from "next/link";
import { requireStockStaff } from "@/lib/supabase/staff";
import { PageSkeleton } from "@/app/walkin/page-skeleton";
import { AppShell } from "@/app/walkin/app-shell";
import { panelClass } from "@/components/panel";
import { primaryActionClass } from "@/components/action-link-styles";

export const metadata = { title: "สต็อก · Taraville Group", robots: { index: false, follow: false } };
export default function StockPage() {
  return <Suspense fallback={<PageSkeleton />}><StockContent /></Suspense>;
}

async function StockContent() {
  const { staff } = await requireStockStaff();
  return <AppShell staff={staff}><section className={panelClass}>
    <h1>สต็อก</h1>
    <p>ระบบสต็อกกำลังจัดทำ เร็วๆ นี้จะใช้งานได้ที่หน้านี้</p>
    <div className="mt-4 flex flex-wrap gap-2">
      <Link className={primaryActionClass} href="/stock/projects" prefetch={false}>โครงการ</Link>
      <Link className={primaryActionClass} href="/stock/catalog" prefetch={false}>ข้อมูลหลัก</Link>
    </div>
  </section></AppShell>;
}
