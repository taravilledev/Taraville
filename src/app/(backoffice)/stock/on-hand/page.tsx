import { Suspense } from "react";
import Link from "next/link";
import { PackageMinus } from "lucide-react";
import { requireStockStaff } from "@/lib/supabase/staff";
import { stockAccess } from "@/lib/stock/access";
import { stockOnHand, stockOpenLots } from "@/lib/stock/issue";
import { stockWorkQueue } from "@/lib/stock/work-queue";
import { PRODUCT_PAGE_SIZE, parsePage } from "@/lib/stock/paging";
import { formatMoney } from "@/lib/sales/money";
import { PageSkeleton } from "@/app/(backoffice)/walkin/page-skeleton";
import { AppShell } from "@/app/(backoffice)/walkin/app-shell";
import { ChipLink, chipRowClass } from "@/components/chip-links";
import { ForbiddenNotice } from "@/components/forbidden-notice";
import { ListDetail } from "@/components/list-detail";
import { pageHeaderClass } from "@/components/page-header";
import { primaryActionClass } from "@/components/action-link-styles";
import { PageStep } from "@/components/ui/icon-button";
import { CostFilterForm } from "../../costs/cost-filter-form";
import { SearchBox } from "../search-box";
import { WorkQueueCard } from "../work-queue-card";
import { LotPanel } from "./lot-panel";
import { StockTable } from "./stock-table";

export const metadata = { title: "ของในคลัง · Taraville Group", robots: { index: false, follow: false } };
type Search = { q?: string; tab?: string; page?: string; product?: string };
export default function OnHandPage({ searchParams }: { searchParams: Promise<Search> }) {
  return <Suspense fallback={<PageSkeleton />}><OnHand searchParams={searchParams} /></Suspense>;
}

async function OnHand({ searchParams }: { searchParams: Promise<Search> }) {
  const query = await searchParams;
  const { supabase, staff } = await requireStockStaff();
  const access = await stockAccess(supabase);
  if (!access?.view) return <AppShell staff={staff}>
    <ForbiddenNotice need="ดูของในคลังได้เฉพาะผู้ที่ได้รับสิทธิ์งานสต็อก" ask="ขอให้ผู้บริหารตั้งสิทธิ์ให้" backHref="/dashboard" backLabel="กลับหน้าหลัก" />
  </AppShell>;
  const inStock = query.tab !== "out";
  const search = (query.q ?? "").trim();
  const page = parsePage(query.page ?? "");
  const read = (stocked: boolean, pageNumber: number, size: number) => stockOnHand(supabase, { search, inStock: stocked, page: pageNumber, size });
  const [data, other, queue] = await Promise.all([read(inStock, page, PRODUCT_PAGE_SIZE), read(!inStock, 1, 1), access.is_executive ? stockWorkQueue(supabase) : null]);
  if (!data || !other) return <AppShell staff={staff}>
    <ForbiddenNotice need="ดูของในคลังได้เฉพาะผู้ที่ได้รับสิทธิ์งานสต็อก" ask="ขอให้ผู้บริหารตั้งสิทธิ์ให้" backHref="/dashboard" backLabel="กลับหน้าหลัก" />
  </AppShell>;
  const picked = inStock ? data.rows.find(row => row.id === query.product) : undefined;
  const shown = inStock ? picked ?? data.rows[0] : undefined;
  const lots = shown ? await stockOpenLots(supabase, shown.id) : null;
  const href = (patch: Partial<Search>) => {
    const next = new URLSearchParams();
    for (const [key, value] of Object.entries({ q: search, tab: inStock ? "" : "out", page: "", product: "", ...patch })) if (value) next.set(key, value);
    return `/stock/on-hand${next.size ? `?${next}` : ""}`;
  };
  const here = page > 1 ? String(page) : "";
  const first = data.total_count === 0 ? 0 : (page - 1) * PRODUCT_PAGE_SIZE + 1;
  const last = Math.min(data.total_count, (page - 1) * PRODUCT_PAGE_SIZE + data.rows.length);
  const value = data.total_value_pre_vat_cents;
  const list = <>
    <div className={chipRowClass}>
      <ChipLink href={href({ tab: "" })} isCurrent={inStock} count={inStock ? data.total_count : other.total_count}>มีของ</ChipLink>
      <ChipLink href={href({ tab: "out" })} isCurrent={!inStock} count={inStock ? other.total_count : data.total_count}>หมดแล้ว</ChipLink>
      <CostFilterForm path="/stock/on-hand" label="ค้นหาสินค้า" keep={{ tab: inStock ? undefined : "out" }} className="min-w-0 max-sm:w-full">
        <SearchBox defaultValue={search} placeholder="ค้นหาสินค้า" />
      </CostFilterForm>
    </div>
    <div className="mt-4">
      {data.rows.length === 0 ? <p className="text-muted-foreground">{search ? "ไม่พบสินค้าที่ค้นหา" : inStock ? "ยังไม่มีสินค้าที่มีของในคลัง" : "ไม่มีสินค้าที่หมด"}</p>
        : <StockTable rows={data.rows} hasCost={value !== undefined} shownId={shown?.id} href={inStock ? id => href({ product: id, page: here }) : undefined} />}
    </div>
    {data.total_count > 0 && <p className="mt-4 text-sm text-muted-foreground">แสดง {first}–{last} จาก {data.total_count} สินค้า{inStock ? "ที่มีของ" : "ที่หมดแล้ว"}</p>}
    <div className="mt-2 flex gap-2">
      {page > 1 && <PageStep to="prev" href={href({ page: String(page - 1) })} />}
      {last < data.total_count && <PageStep to="next" href={href({ page: String(page + 1) })} />}
    </div>
  </>;
  return <AppShell staff={staff}>
    <div className={pageHeaderClass}>
      <div><h1>ของในคลัง</h1><p>{value === undefined ? "จำนวนที่เหลือตอนนี้" : `มูลค่ารวม ${formatMoney(value)} บาท (ก่อน VAT)`} ไม่รวมของที่ส่งตรงหน้างาน</p></div>
      {access.issue && <Link className={primaryActionClass} href="/stock/issue" prefetch={false}><PackageMinus aria-hidden="true" />เบิกสินค้า</Link>}
    </div>
    {queue && queue.bills.length > 0 && <WorkQueueCard queue={queue} canIssue={access.issue} />}
    <div className="mt-5">
      {/* The same frame without a product: another one would replace the search box while it is typed in. */}
      <ListDetail list={list} detail={shown && lots && <LotPanel product={shown} lots={lots} canIssue={access.issue} />} isPicked={picked !== undefined}
        backHref={href({ page: here })} backLabel="กลับไปรายการสินค้า" className={shown ? "@min-[768px]/list-detail:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]" : "@min-[768px]/list-detail:grid-cols-1"} />
    </div>
  </AppShell>;
}
