import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireStockStaff } from "@/lib/supabase/staff";
import { stockAccess } from "@/lib/stock/access";
import { stockCatalog } from "@/lib/stock/catalog";
import { PageSkeleton } from "@/app/(backoffice)/walkin/page-skeleton";
import { AppShell } from "@/app/(backoffice)/walkin/app-shell";
import { ForbiddenNotice } from "@/components/forbidden-notice";
import { factsClass } from "@/components/facts";
import { pageHeaderClass } from "@/components/page-header";
import { Panel } from "@/components/panel";
import { Status } from "@/components/status";
import { textActionClass } from "@/components/action-link-styles";
import { ReadOnlyNotice } from "../../../read-only-notice";
import { EditProductForm } from "../../catalog-forms";

export const metadata = { title: "สินค้า · สต็อก · Taraville Group", robots: { index: false, follow: false } };
export default function ProductPage({ params }: { params: Promise<{ id: string }> }) {
  return <Suspense fallback={<PageSkeleton />}><Product params={params} /></Suspense>;
}

async function Product({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, staff } = await requireStockStaff();
  const [catalog, access] = await Promise.all([stockCatalog(supabase), stockAccess(supabase)]);
  if (!catalog || !access) return <AppShell staff={staff}>
    <ForbiddenNotice need="ดูสินค้าได้เฉพาะผู้ที่ได้รับสิทธิ์งานสต็อก" ask="ขอให้ผู้บริหารตั้งสิทธิ์ให้" backHref="/stock" backLabel="กลับหน้าสต็อก" />
  </AppShell>;
  const product = catalog.products.find(item => item.id === id);
  if (!product) notFound();
  const unit = catalog.units.find(item => item.id === product.unit_id);
  return <AppShell staff={staff}>
    <Link className={textActionClass} href="/stock/catalog?tab=products" prefetch={false}>← สินค้า</Link>
    <div className={`${pageHeaderClass} mt-2`}>
      <div><h1>{product.name}</h1><p>หน่วย {unit?.label}</p></div>
      {product.is_active ? <Status tone="success">ใช้งานอยู่</Status> : <Status tone="inactive">ปิดใช้งาน</Status>}
    </div>
    {access.product_maintain
      ? <Panel className="mt-6"><h2>แก้ไขสินค้า</h2><EditProductForm product={product} units={catalog.units} /></Panel>
      : <><ReadOnlyNotice grant="stock.product.maintain" />
        <Panel className="mt-6"><dl className={factsClass}>
          <div><dt>หน่วย</dt><dd>{unit?.label}</dd></div>
          <div><dt>ทศนิยมของจำนวน</dt><dd>{product.qty_decimals}</dd></div>
        </dl></Panel></>}
  </AppShell>;
}
