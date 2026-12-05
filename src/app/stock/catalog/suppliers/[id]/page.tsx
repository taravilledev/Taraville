import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireStockStaff } from "@/lib/supabase/staff";
import { stockAccess } from "@/lib/stock/access";
import { stockCatalog } from "@/lib/stock/catalog";
import { PageSkeleton } from "@/app/walkin/page-skeleton";
import { AppShell } from "@/app/walkin/app-shell";
import { ForbiddenNotice } from "@/components/forbidden-notice";
import { factsClass } from "@/components/facts";
import { pageHeaderClass } from "@/components/page-header";
import { Panel } from "@/components/panel";
import { Status } from "@/components/status";
import { textActionClass } from "@/components/action-link-styles";
import { ReadOnlyNotice } from "../../../read-only-notice";
import { EditSupplierForm } from "../../supplier-forms";

export const metadata = { title: "ผู้ขาย · สต็อก · Taraville Group", robots: { index: false, follow: false } };
export default function SupplierPage({ params }: { params: Promise<{ id: string }> }) {
  return <Suspense fallback={<PageSkeleton />}><Supplier params={params} /></Suspense>;
}

async function Supplier({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, staff } = await requireStockStaff();
  const [catalog, access] = await Promise.all([stockCatalog(supabase), stockAccess(supabase)]);
  if (!catalog || !access) return <AppShell staff={staff}>
    <ForbiddenNotice need="ดูผู้ขายได้เฉพาะผู้ที่ได้รับสิทธิ์งานสต็อก" ask="ขอให้ผู้บริหารตั้งสิทธิ์ให้" backHref="/stock" backLabel="กลับหน้าสต็อก" />
  </AppShell>;
  const supplier = catalog.suppliers.find(item => item.id === id);
  if (!supplier) notFound();
  return <AppShell staff={staff}>
    <Link className={textActionClass} href="/stock/catalog?tab=suppliers" prefetch={false}>← ผู้ขาย</Link>
    <div className={`${pageHeaderClass} mt-2`}>
      <div><h1>{supplier.name}</h1><p>{supplier.tax_id ? `เลขผู้เสียภาษี ${supplier.tax_id}` : "ยังไม่ระบุเลขผู้เสียภาษี"}</p></div>
      {supplier.is_active ? <Status tone="success">ใช้งานอยู่</Status> : <Status tone="inactive">ปิดใช้งาน</Status>}
    </div>
    {access.supplier_maintain
      ? <Panel className="mt-6"><h2>แก้ไขผู้ขาย</h2><EditSupplierForm supplier={supplier} /></Panel>
      : <><ReadOnlyNotice grant="stock.supplier.maintain" />
        <Panel className="mt-6"><dl className={factsClass}>
          <div><dt>ผู้ติดต่อ</dt><dd>{supplier.contact || "-"}</dd></div>
          <div><dt>โทร</dt><dd>{supplier.phone || "-"}</dd></div>
          <div><dt>ที่อยู่</dt><dd>{supplier.address || "-"}</dd></div>
        </dl></Panel></>}
  </AppShell>;
}
