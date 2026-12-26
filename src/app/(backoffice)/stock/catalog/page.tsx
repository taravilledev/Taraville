import { Suspense } from "react";
import Link from "next/link";
import { requireStockStaff } from "@/lib/supabase/staff";
import { stockAccess } from "@/lib/stock/access";
import { stockCatalog } from "@/lib/stock/catalog";
import { parsePage } from "@/lib/stock/paging";
import { PageSkeleton } from "@/app/(backoffice)/walkin/page-skeleton";
import { AppShell } from "@/app/(backoffice)/walkin/app-shell";
import { Drawer } from "@/components/drawer";
import { ForbiddenNotice } from "@/components/forbidden-notice";
import { pageHeaderClass } from "@/components/page-header";
import { Panel } from "@/components/panel";
import { TabCount, tabLinksClass } from "@/components/tab-links";
import { secondaryActionClass } from "@/components/action-link-styles";
import { Archive } from "lucide-react";
import { saveExpenseCategory, saveUnit } from "./actions";
import { AddLabelledForm, LabelledList } from "./catalog-forms";
import { Products, Suppliers, addButton } from "./catalog-lists";

export const metadata = { title: "สินค้าและผู้ขาย · Taraville Group", robots: { index: false, follow: false } };
type Params = Promise<{ tab?: string | string[]; q?: string | string[]; page?: string | string[] }>;
export default function CatalogPage({ searchParams }: { searchParams: Params }) {
  return <Suspense fallback={<PageSkeleton />}><Catalog searchParams={searchParams} /></Suspense>;
}

const tabs = [
  { key: "products", label: "สินค้า", executiveOnly: false },
  { key: "suppliers", label: "ผู้ขาย", executiveOnly: false },
  { key: "units", label: "หน่วย", executiveOnly: true },
  { key: "categories", label: "หมวดค่าใช้จ่าย", executiveOnly: true },
] as const;
const one = (value: string | string[] | undefined) => (typeof value === "string" ? value : "");

async function Catalog({ searchParams }: { searchParams: Params }) {
  const { supabase, staff } = await requireStockStaff();
  const isExecutive = staff.role === "executive";
  const params = await searchParams;
  const visibleTabs = tabs.filter(tab => isExecutive || !tab.executiveOnly);
  const tab = visibleTabs.find(item => item.key === one(params.tab))?.key ?? "products";
  const search = one(params.q).trim().slice(0, 200);
  const [catalog, access] = await Promise.all([stockCatalog(supabase), stockAccess(supabase)]);
  if (!catalog || !access) return <AppShell staff={staff}>
    <ForbiddenNotice need="ดูสินค้าและผู้ขายได้เฉพาะผู้ที่ได้รับสิทธิ์งานสต็อก" ask="ขอให้ผู้บริหารตั้งสิทธิ์ให้" backHref="/dashboard" backLabel="กลับหน้าหลัก" />
  </AppShell>;
  const counts = { products: catalog.products.length, suppliers: catalog.suppliers.length, units: catalog.units.length, categories: catalog.expense_categories.length };
  return <AppShell staff={staff}>
    <div className={pageHeaderClass}><div><h1>สินค้าและผู้ขาย</h1><p>ใช้ร่วมกันในบิลซื้อ การเบิก และค่าใช้จ่าย</p></div>
      {(access.product_maintain || access.supplier_maintain) && <Link className={secondaryActionClass} href="/stock/catalog/legacy" prefetch={false}><Archive aria-hidden="true" />ของจากระบบเก่า</Link>}</div>
    <nav className={`${tabLinksClass} mt-6`} aria-label="หมวดรายการ">
      {visibleTabs.map(item => <Link key={item.key} href={`/stock/catalog?tab=${item.key}`} prefetch={false} aria-current={item.key === tab ? "page" : undefined}>
        {item.label}<TabCount>{counts[item.key]}</TabCount></Link>)}
    </nav>
    {tab === "products" && <Products catalog={catalog} access={access} search={search} page={parsePage(one(params.page))} />}
    {tab === "suppliers" && <Suppliers catalog={catalog} access={access} search={search} />}
    {tab === "units" && <Panel className="mt-6"><h2>หน่วย</h2>
      <p className="mb-4 text-muted-foreground">เปลี่ยนชื่อหน่วยได้โดยความหมายต้องไม่เปลี่ยน เช่น ห้ามเปลี่ยน &quot;ถุง&quot; เป็น &quot;กิโลกรัม&quot;</p>
      <div className="mb-4"><Drawer isCentred name="new-unit" title="เพิ่มหน่วยใหม่" trigger={addButton("เพิ่มหน่วย")}>
        <AddLabelledForm save={saveUnit} noun="หน่วย" idPrefix="unit" maxLength={50} /></Drawer></div>
      <LabelledList items={catalog.units} save={saveUnit} noun="หน่วย" idPrefix="unit" maxLength={50} /></Panel>}
    {tab === "categories" && <Panel className="mt-6"><h2>หมวดค่าใช้จ่าย</h2>
      <div className="mb-4"><Drawer isCentred name="new-category" title="เพิ่มหมวดค่าใช้จ่ายใหม่" trigger={addButton("เพิ่มหมวด")}>
        <AddLabelledForm save={saveExpenseCategory} noun="หมวด" idPrefix="category" maxLength={100} /></Drawer></div>
      <LabelledList items={catalog.expense_categories} save={saveExpenseCategory} noun="หมวด" idPrefix="category" maxLength={100} /></Panel>}
  </AppShell>;
}
