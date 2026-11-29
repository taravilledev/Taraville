import { Suspense } from "react";
import Link from "next/link";
import { requireStockStaff } from "@/lib/supabase/staff";
import { matchesSearch, stockCatalog, type StockCatalog } from "@/lib/stock/catalog";
import { PageSkeleton } from "@/app/walkin/page-skeleton";
import { AppShell } from "@/app/walkin/app-shell";
import { DataRow, DataTable, RowLink } from "@/components/data-table";
import { ForbiddenNotice } from "@/components/forbidden-notice";
import { pageHeaderClass } from "@/components/page-header";
import { Panel } from "@/components/panel";
import { Status } from "@/components/status";
import { tabLinksClass } from "@/components/tab-links";
import { textActionClass } from "@/components/action-link-styles";
import { Input } from "@/components/ui/input";
import { buttonVariants } from "@/components/ui/button";
import { saveExpenseCategory, saveUnit } from "./actions";
import { AddProductForm, EditProductForm, LabelledList } from "./catalog-forms";
import { AddSupplierForm, EditSupplierForm } from "./supplier-forms";

export const metadata = { title: "ข้อมูลหลัก · สต็อก · Taraville Group", robots: { index: false, follow: false } };
type Params = Promise<{ tab?: string | string[]; q?: string | string[]; edit?: string | string[] }>;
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
const inactiveStatus = <Status tone="inactive">ปิดใช้งาน</Status>;
const activeStatus = <Status tone="success">ใช้งานอยู่</Status>;

async function Catalog({ searchParams }: { searchParams: Params }) {
  const { supabase, staff } = await requireStockStaff();
  const isExecutive = staff.role === "executive";
  const params = await searchParams;
  const visibleTabs = tabs.filter(tab => isExecutive || !tab.executiveOnly);
  const tab = visibleTabs.find(item => item.key === one(params.tab))?.key ?? "products";
  const search = one(params.q).trim().slice(0, 200);
  const catalog = await stockCatalog(supabase);
  if (!catalog) return <AppShell staff={staff}>
    <ForbiddenNotice need="ดูข้อมูลหลักสต็อกได้เฉพาะผู้ที่ได้รับสิทธิ์งานสต็อก" ask="ขอให้ผู้บริหารตั้งสิทธิ์ให้" backHref="/stock" backLabel="กลับหน้าสต็อก" />
  </AppShell>;
  return <AppShell staff={staff}>
    <Link className={textActionClass} href="/stock" prefetch={false}>← สต็อก</Link>
    <div className={`${pageHeaderClass} mt-2`}><div><h1>ข้อมูลหลัก</h1><p>สินค้า ผู้ขาย หน่วย และหมวดค่าใช้จ่ายที่ใช้ร่วมกันทุกงานสต็อก</p></div></div>
    <nav className={`${tabLinksClass} mt-6`} aria-label="ข้อมูลหลัก">
      {visibleTabs.map(item => <Link key={item.key} href={`/stock/catalog?tab=${item.key}`} prefetch={false} aria-current={item.key === tab ? "page" : undefined}>{item.label}</Link>)}
    </nav>
    {tab === "products" && <Products catalog={catalog} search={search} edit={one(params.edit)} />}
    {tab === "suppliers" && <Suppliers catalog={catalog} search={search} edit={one(params.edit)} />}
    {tab === "units" && <Panel className="mt-6"><h2>หน่วย</h2>
      <p className="mb-4 text-muted-foreground">เปลี่ยนชื่อหน่วยได้โดยความหมายต้องไม่เปลี่ยน เช่น ห้ามเปลี่ยน &quot;ถุง&quot; เป็น &quot;กิโลกรัม&quot;</p>
      <LabelledList items={catalog.units} save={saveUnit} noun="หน่วย" idPrefix="unit" maxLength={50} /></Panel>}
    {tab === "categories" && <Panel className="mt-6"><h2>หมวดค่าใช้จ่าย</h2>
      <LabelledList items={catalog.expense_categories} save={saveExpenseCategory} noun="หมวด" idPrefix="category" maxLength={100} /></Panel>}
  </AppShell>;
}

function SearchBox({ tab, search, placeholder }: { tab: string; search: string; placeholder: string }) {
  return <form className="mt-6 flex gap-2" role="search" action="/stock/catalog">
    <input type="hidden" name="tab" value={tab} />
    <Input name="q" defaultValue={search} maxLength={200} placeholder={placeholder} aria-label={placeholder} />
    <button type="submit" className={buttonVariants({ variant: "outline", size: "auto" })}>ค้นหา</button>
  </form>;
}

// shortcut: the search runs on the server over the whole list and the table is not paged (~1800 products after the import); page it when the screen lags.
function Products({ catalog, search, edit }: { catalog: StockCatalog; search: string; edit: string }) {
  const unitLabel = new Map(catalog.units.map(unit => [unit.id, unit.label]));
  const rows = catalog.products.filter(product => matchesSearch(search, product.name));
  const editing = catalog.products.find(product => product.id === edit);
  const href = (id: string) => `/stock/catalog?tab=products&edit=${id}${search ? `&q=${encodeURIComponent(search)}` : ""}`;
  return <>
    <SearchBox tab="products" search={search} placeholder="ค้นหาชื่อสินค้า" />
    {editing && <Panel className="mt-6"><h2>แก้ไขสินค้า</h2><EditProductForm key={editing.id} product={editing} units={catalog.units} />
      <Link className={`${textActionClass} mt-4`} href={`/stock/catalog?tab=products${search ? `&q=${encodeURIComponent(search)}` : ""}`} prefetch={false}>ปิดการแก้ไข</Link></Panel>}
    <div className="mt-4">
      <DataTable label="ตารางสินค้า">
        <thead><tr><th scope="col">ชื่อสินค้า</th><th scope="col">หน่วย</th><th scope="col">ทศนิยม</th><th scope="col">สถานะ</th></tr></thead>
        <tbody>{rows.map(product => <DataRow key={product.id}>
          <td><RowLink href={href(product.id)}>{product.name}</RowLink></td>
          <td>{unitLabel.get(product.unit_id)}</td><td>{product.qty_decimals}</td>
          <td>{product.is_active ? activeStatus : inactiveStatus}</td>
        </DataRow>)}</tbody>
      </DataTable>
      {rows.length === 0 && <p className="mt-4 text-muted-foreground">{search ? "ไม่พบสินค้าที่ค้นหา" : "ยังไม่มีสินค้า"}</p>}
    </div>
    <Panel className="mt-6"><h2>เพิ่มสินค้าใหม่</h2><AddProductForm units={catalog.units} /></Panel>
  </>;
}

function Suppliers({ catalog, search, edit }: { catalog: StockCatalog; search: string; edit: string }) {
  const rows = catalog.suppliers.filter(supplier => matchesSearch(search, supplier.name, supplier.tax_id, supplier.contact, supplier.phone));
  const editing = catalog.suppliers.find(supplier => supplier.id === edit);
  const href = (id: string) => `/stock/catalog?tab=suppliers&edit=${id}${search ? `&q=${encodeURIComponent(search)}` : ""}`;
  return <>
    <SearchBox tab="suppliers" search={search} placeholder="ค้นหาชื่อ เลขผู้เสียภาษี ผู้ติดต่อ หรือโทร" />
    {editing && <Panel className="mt-6"><h2>แก้ไขผู้ขาย</h2><EditSupplierForm key={editing.id} supplier={editing} />
      <Link className={`${textActionClass} mt-4`} href={`/stock/catalog?tab=suppliers${search ? `&q=${encodeURIComponent(search)}` : ""}`} prefetch={false}>ปิดการแก้ไข</Link></Panel>}
    <div className="mt-4">
      <DataTable label="ตารางผู้ขาย">
        <thead><tr><th scope="col">ชื่อผู้ขาย</th><th scope="col">เลขผู้เสียภาษี</th><th scope="col">ผู้ติดต่อ</th><th scope="col">โทร</th><th scope="col">สถานะ</th></tr></thead>
        <tbody>{rows.map(supplier => <DataRow key={supplier.id}>
          <td><RowLink href={href(supplier.id)}>{supplier.name}</RowLink></td>
          <td>{supplier.tax_id}</td><td>{supplier.contact}</td><td>{supplier.phone}</td>
          <td>{supplier.is_active ? activeStatus : inactiveStatus}</td>
        </DataRow>)}</tbody>
      </DataTable>
      {rows.length === 0 && <p className="mt-4 text-muted-foreground">{search ? "ไม่พบผู้ขายที่ค้นหา" : "ยังไม่มีผู้ขาย"}</p>}
    </div>
    <Panel className="mt-6"><h2>เพิ่มผู้ขายใหม่</h2><AddSupplierForm /></Panel>
  </>;
}
