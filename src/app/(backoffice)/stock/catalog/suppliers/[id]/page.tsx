import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireStockStaff } from "@/lib/supabase/staff";
import { stockAccess } from "@/lib/stock/access";
import { stockCatalog } from "@/lib/stock/catalog";
import { stockBills, supplierVatDefault } from "@/lib/stock/bills";
import { billStateLabel, signedMoney, vatModeLabel } from "@/lib/stock/bill-labels";
import { formatThaiDate } from "@/lib/stock/opening-input";
import { PageSkeleton } from "@/app/(backoffice)/walkin/page-skeleton";
import { AppShell } from "@/app/(backoffice)/walkin/app-shell";
import { ForbiddenNotice } from "@/components/forbidden-notice";
import { factsClass } from "@/components/facts";
import { pageHeaderClass } from "@/components/page-header";
import { Panel } from "@/components/panel";
import { Status } from "@/components/status";
import { textActionClass } from "@/components/action-link-styles";
import { ReadOnlyNotice } from "../../../read-only-notice";
import { EditSupplierForm } from "../../supplier-forms";
import { BackLink } from "@/components/back-link";

export const metadata = { title: "ผู้ขาย · Taraville Group", robots: { index: false, follow: false } };
export default function SupplierPage({ params }: { params: Promise<{ id: string }> }) {
  return <Suspense fallback={<PageSkeleton />}><Supplier params={params} /></Suspense>;
}

async function Supplier({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, staff } = await requireStockStaff();
  const [catalog, access] = await Promise.all([stockCatalog(supabase), stockAccess(supabase)]);
  if (!catalog || !access) return <AppShell staff={staff}>
    <ForbiddenNotice need="ดูผู้ขายได้เฉพาะผู้ที่ได้รับสิทธิ์งานสต็อก" ask="ขอให้ผู้บริหารตั้งสิทธิ์ให้" backHref="/dashboard" backLabel="กลับหน้าหลัก" />
  </AppShell>;
  const supplier = catalog.suppliers.find(item => item.id === id);
  if (!supplier) notFound();
  // ADR 0069 Decision 6: the VAT habit and the supplier's bills, for those who record bills.
  const canBills = access.receive && access.cost_view;
  const [vatDefault, bills] = access.receive ? await Promise.all([supplierVatDefault(supabase, id), canBills ? stockBills(supabase, { supplierId: id }) : Promise.resolve(null)]) : [null, null];
  return <AppShell staff={staff}>
    <BackLink href="/stock/catalog?tab=suppliers">สินค้าและผู้ขาย</BackLink>
    <div className={`${pageHeaderClass} mt-2`}>
      <div><h1>{supplier.name}</h1><p>{supplier.tax_id ? `เลขผู้เสียภาษี ${supplier.tax_id}` : "ยังไม่ระบุเลขผู้เสียภาษี"}</p>
        {access.receive && <p>VAT ล่าสุด: {vatDefault ? `${vatModeLabel[vatDefault.vat_mode]} · ${vatDefault.number} · ${formatThaiDate(vatDefault.bill_date)}` : "ยังไม่มีบิล"}</p>}</div>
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
    {bills && <Panel className="mt-6"><h2>บิลของผู้ขายนี้</h2>
      {bills.bills.length === 0 ? <p className="text-muted-foreground">ยังไม่มีบิล</p> : <div className="overflow-x-auto"><table className="w-full text-sm">
        <thead><tr className="text-left"><th>เลขที่</th><th>วันที่บิล</th><th>เลขบิลผู้ขาย</th><th>VAT</th><th>ยอดรวม</th><th>สถานะ</th></tr></thead>
        <tbody>{bills.bills.map(bill => <tr key={bill.id} className="border-t">
          <td className="py-2 pr-2"><Link className={textActionClass} href={`/stock/bills/${bill.id}`} prefetch={false}>{bill.number ?? "ร่าง · ยังไม่มีเลข"}</Link></td>
          <td className="py-2 pr-2">{bill.bill_date ? formatThaiDate(bill.bill_date) : "-"}</td>
          <td className="py-2 pr-2">{bill.supplier_bill_no ?? "-"}</td>
          <td className="py-2 pr-2">{bill.vat_mode ? vatModeLabel[bill.vat_mode] : "-"}</td>
          <td className="py-2 pr-2">{bill.total_cents ? signedMoney(bill.total_cents) : "-"}</td>
          <td className="py-2">{billStateLabel[bill.state]}</td>
        </tr>)}</tbody></table></div>}
    </Panel>}
  </AppShell>;
}
