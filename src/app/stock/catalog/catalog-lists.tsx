import type { ReactNode } from "react";
import Link from "next/link";
import { matchesSearch, type StockCatalog } from "@/lib/stock/catalog";
import type { StockAccess } from "@/lib/stock/access";
import { paginate } from "@/lib/stock/paging";
import { DataRow, DataTable, RowLink } from "@/components/data-table";
import { Drawer } from "@/components/drawer";
import { Status } from "@/components/status";
import { Input } from "@/components/ui/input";
import { buttonVariants } from "@/components/ui/button";
import { ReadOnlyNotice } from "../read-only-notice";
import { AddProductForm } from "./catalog-forms";
import { AddSupplierForm } from "./supplier-forms";

const inactiveStatus = <Status tone="inactive">ปิดใช้งาน</Status>;
const activeStatus = <Status tone="success">ใช้งานอยู่</Status>;
const pageLinkClass = "inline-flex min-h-(--tap-min) items-center px-3 text-primary no-underline";

/** The search box with an optional add button beside it; `add` is a Drawer, rendered only when the caller may add. */
export function SearchRow({ tab, search, placeholder, add }: { tab: string; search: string; placeholder: string; add?: ReactNode }) {
  return <div className="mt-6 flex flex-wrap items-center gap-2">
    <form className="flex min-w-0 flex-1 gap-2" role="search" action="/stock/catalog">
      <input type="hidden" name="tab" value={tab} />
      <Input name="q" defaultValue={search} maxLength={200} placeholder={placeholder} aria-label={placeholder} />
      <button type="submit" className={buttonVariants({ variant: "outline", size: "auto" })}>ค้นหา</button>
    </form>
    {add}
  </div>;
}

export const addButton = (label: string) => <button type="button" className={buttonVariants({ size: "auto" })}>{label}</button>;

function Pager({ tab, search, view }: { tab: string; search: string; view: ReturnType<typeof paginate> }) {
  const href = (page: number) => `/stock/catalog?tab=${tab}&page=${page}${search ? `&q=${encodeURIComponent(search)}` : ""}`;
  if (view.total === 0) return null;
  return <div className="my-6 flex flex-col items-center gap-2">
    <p className="m-0 text-sm text-muted-foreground">แสดง {view.first.toLocaleString("th-TH")}–{view.last.toLocaleString("th-TH")} จาก {view.total.toLocaleString("th-TH")}</p>
    {view.pageCount > 1 && <nav className="flex flex-wrap items-center justify-center gap-2" aria-label="เปลี่ยนหน้ารายการ">
      {view.page > 1 && <Link href={href(view.page - 1)} prefetch={false} className={pageLinkClass}>← ก่อนหน้า</Link>}
      <span aria-current="page" className="font-bold">หน้า {view.page} / {view.pageCount}</span>
      {view.page < view.pageCount && <Link href={href(view.page + 1)} prefetch={false} className={pageLinkClass}>ถัดไป →</Link>}
    </nav>}
  </div>;
}

// shortcut: stock_catalog still returns every product (~1800) and the page slices it after the search; move the paging into the RPC when the reply gets slow.
export function Products({ catalog, access, search, page }: { catalog: StockCatalog; access: StockAccess; search: string; page: number }) {
  const unitLabel = new Map(catalog.units.map(unit => [unit.id, unit.label]));
  const view = paginate(catalog.products.filter(product => matchesSearch(search, product.name)), page);
  return <>
    <SearchRow tab="products" search={search} placeholder="ค้นหาชื่อสินค้า" add={access.product_maintain &&
      <Drawer isCentred name="new-product" title="เพิ่มสินค้าใหม่" trigger={addButton("เพิ่มสินค้า")}><AddProductForm units={catalog.units} /></Drawer>} />
    {!access.product_maintain && <ReadOnlyNotice grant="stock.product.maintain" />}
    <div className="mt-4">
      <DataTable label="ตารางสินค้า">
        <thead><tr><th scope="col">ชื่อสินค้า</th><th scope="col">หน่วย</th><th scope="col">ทศนิยม</th><th scope="col">สถานะ</th></tr></thead>
        <tbody>{view.rows.map(product => <DataRow key={product.id}>
          <td><RowLink href={`/stock/catalog/products/${product.id}`}>{product.name}</RowLink></td>
          <td>{unitLabel.get(product.unit_id)}</td><td>{product.qty_decimals}</td>
          <td>{product.is_active ? activeStatus : inactiveStatus}</td>
        </DataRow>)}</tbody>
      </DataTable>
      {view.total === 0 && <p className="mt-4 text-muted-foreground">{search ? "ไม่พบสินค้าที่ค้นหา" : "ยังไม่มีสินค้า"}</p>}
    </div>
    <Pager tab="products" search={search} view={view} />
  </>;
}

export function Suppliers({ catalog, access, search }: { catalog: StockCatalog; access: StockAccess; search: string }) {
  const rows = catalog.suppliers.filter(supplier => matchesSearch(search, supplier.name, supplier.tax_id, supplier.contact, supplier.phone));
  return <>
    <SearchRow tab="suppliers" search={search} placeholder="ค้นหาชื่อ เลขผู้เสียภาษี ผู้ติดต่อ หรือโทร" add={access.supplier_maintain &&
      <Drawer isCentred name="new-supplier" title="เพิ่มผู้ขายใหม่" trigger={addButton("เพิ่มผู้ขาย")}><AddSupplierForm /></Drawer>} />
    {!access.supplier_maintain && <ReadOnlyNotice grant="stock.supplier.maintain" />}
    <div className="mt-4">
      <DataTable label="ตารางผู้ขาย">
        <thead><tr><th scope="col">ชื่อผู้ขาย</th><th scope="col">เลขผู้เสียภาษี</th><th scope="col">ผู้ติดต่อ</th><th scope="col">โทร</th><th scope="col">สถานะ</th></tr></thead>
        <tbody>{rows.map(supplier => <DataRow key={supplier.id}>
          <td><RowLink href={`/stock/catalog/suppliers/${supplier.id}`}>{supplier.name}</RowLink></td>
          <td>{supplier.tax_id}</td><td>{supplier.contact}</td><td>{supplier.phone}</td>
          <td>{supplier.is_active ? activeStatus : inactiveStatus}</td>
        </DataRow>)}</tbody>
      </DataTable>
      {rows.length === 0 && <p className="mt-4 text-muted-foreground">{search ? "ไม่พบผู้ขายที่ค้นหา" : "ยังไม่มีผู้ขาย"}</p>}
    </div>
  </>;
}
