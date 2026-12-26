import { Suspense } from "react";
import Link from "next/link";
import { requireStockStaff } from "@/lib/supabase/staff";
import { stockAccess } from "@/lib/stock/access";
import { stockOnHand, stockOpenLots } from "@/lib/stock/issue";
import { stockWorkQueue } from "@/lib/stock/work-queue";
import { PRODUCT_PAGE_SIZE, parsePage } from "@/lib/stock/paging";
import { formatThaiDate } from "@/lib/stock/opening-input";
import { formatMoney } from "@/lib/sales/money";
import { PageSkeleton } from "@/app/(backoffice)/walkin/page-skeleton";
import { AppShell } from "@/app/(backoffice)/walkin/app-shell";
import { ForbiddenNotice } from "@/components/forbidden-notice";
import { pageHeaderClass } from "@/components/page-header";
import { Panel } from "@/components/panel";
import { primaryActionClass, secondaryActionClass, textActionClass } from "@/components/action-link-styles";
import { Status } from "@/components/status";
import { PageStep, SearchButton } from "@/components/ui/icon-button";
import { WorkQueueCard } from "../work-queue-card";

export const metadata = { title: "ของในคลัง · Taraville Group", robots: { index: false, follow: false } };
type Search = { q?: string; tab?: string; page?: string; product?: string };
export default function OnHandPage({ searchParams }: { searchParams: Promise<Search> }) {
  return <Suspense fallback={<PageSkeleton />}><OnHand searchParams={searchParams} /></Suspense>;
}

const uuid = /^[0-9a-f-]{36}$/i;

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
  const [data, queue] = await Promise.all([stockOnHand(supabase, { search, inStock, page, size: PRODUCT_PAGE_SIZE }), access.is_executive ? stockWorkQueue(supabase) : null]);
  if (!data) return <AppShell staff={staff}>
    <ForbiddenNotice need="ดูของในคลังได้เฉพาะผู้ที่ได้รับสิทธิ์งานสต็อก" ask="ขอให้ผู้บริหารตั้งสิทธิ์ให้" backHref="/dashboard" backLabel="กลับหน้าหลัก" />
  </AppShell>;
  const selected = data.rows.find(row => row.id === query.product);
  const lots = selected && uuid.test(selected.id) ? await stockOpenLots(supabase, selected.id) : null;
  const href = (patch: Partial<Search>) => {
    const next = new URLSearchParams();
    for (const [key, value] of Object.entries({ q: search, tab: inStock ? "" : "out", page: "", product: "", ...patch })) if (value) next.set(key, value);
    return `/stock/on-hand${next.size ? `?${next}` : ""}`;
  };
  const first = data.total_count === 0 ? 0 : (page - 1) * PRODUCT_PAGE_SIZE + 1;
  const last = Math.min(data.total_count, (page - 1) * PRODUCT_PAGE_SIZE + data.rows.length);
  const cost = data.total_value_pre_vat_cents !== undefined;
  return <AppShell staff={staff}>
    <div className={pageHeaderClass}>
      <div><h1>ของในคลัง</h1><p>จำนวนที่เหลือตอนนี้ · ไม่รวมของที่ส่งตรงหน้างาน</p></div>
      {cost && <div className="text-right"><p className="m-0 text-sm">มูลค่าในคลัง (ก่อน VAT)</p><p className="m-0 text-title font-bold">{formatMoney(data.total_value_pre_vat_cents!)} บาท</p></div>}
    </div>
    {queue && queue.bills.length > 0 && <WorkQueueCard queue={queue} />}
    <Panel className="mt-6">
      <form method="get" className="mb-4 flex flex-wrap items-end gap-2">
        <label>ค้นหาสินค้า <input name="q" defaultValue={search} className="rounded-sm border px-2 py-1" /></label>
        {!inStock && <input type="hidden" name="tab" value="out" />}
        <SearchButton />
      </form>
      <div className="mb-4 flex flex-wrap gap-2" aria-label="สถานะสต็อก">
        <Link prefetch={false} href={href({ tab: "" })} className={inStock ? primaryActionClass : secondaryActionClass}>มีของ</Link>
        <Link prefetch={false} href={href({ tab: "out" })} className={!inStock ? primaryActionClass : secondaryActionClass}>หมดแล้ว</Link>
      </div>
      {data.rows.length === 0 ? <p className="text-muted-foreground">{search ? "ไม่พบสินค้าที่ค้นหา" : inStock ? "ยังไม่มีสินค้าที่มีของในคลัง" : "ไม่มีสินค้าที่หมด"}</p> : <div className="relative overflow-x-auto"><table className="w-full min-w-[40rem] text-sm">
        <thead><tr className="text-left"><th>สินค้า</th><th>คงเหลือ</th><th>ล็อต</th><th>รับเข้าล่าสุด</th>{cost && <th>มูลค่า (ก่อน VAT)</th>}<th><span className="sr-only">เปิด</span></th></tr></thead>
        <tbody>{data.rows.map(row => <tr key={row.id} className="border-t align-top">
          <td className="py-2 pr-2">{row.name}{!row.is_active && <> <Status tone="inactive">ปิดแล้ว</Status></>}</td>
          <td className="py-2 pr-2">{Number(row.qty).toFixed(row.qty_decimals)} {row.unit}</td>
          <td className="py-2 pr-2">{row.lots}</td>
          <td className="py-2 pr-2">{row.last_received_at ? formatThaiDate(row.last_received_at) : "-"}</td>
          {cost && <td className="py-2 pr-2">{row.value_pre_vat_cents ? formatMoney(row.value_pre_vat_cents) : "-"}</td>}
          <td className="py-2">{inStock && <Link className={textActionClass} prefetch={false} href={href({ product: row.id })}>เปิด</Link>}</td>
        </tr>)}</tbody>
      </table></div>}
      {data.total_count > 0 && <p className="mt-4 text-muted-foreground">แสดง {first}–{last} จาก {data.total_count} สินค้า{inStock ? "ที่มีของ" : "ที่หมดแล้ว"}</p>}
      <div className="mt-2 flex gap-2">
        {page > 1 && <PageStep to="prev" href={href({ page: String(page - 1) })} />}
        {last < data.total_count && <PageStep to="next" href={href({ page: String(page + 1) })} />}
      </div>
    </Panel>
    {selected && lots && <Panel className="mt-4">
      <h2>ล็อตตามลำดับที่จะถูกเบิก · {selected.name}</h2>
      {lots.length === 0 ? <p className="text-muted-foreground">ไม่มีล็อตที่เหลือ</p> : <ol className="m-0 pl-5">{lots.map(lot => <li key={lot.id} className="py-1">
        {lot.doc_number ?? "-"} · {formatThaiDate(lot.fifo_at)} · รับ {Number(lot.quantity).toFixed(selected.qty_decimals)} · เหลือ {Number(lot.open_qty).toFixed(selected.qty_decimals)} {selected.unit}
        {lot.unit_cost_pre_vat_cents && ` · ${formatMoney(lot.unit_cost_pre_vat_cents)} / หน่วย`}</li>)}</ol>}
      <p className="mt-3 text-sm text-muted-foreground">ยอดยกมาถูกเบิกก่อนเสมอ แล้วตามด้วยล็อตที่รับก่อน</p>
      {access.issue && <Link className={primaryActionClass} prefetch={false} href={`/stock/issue?product=${selected.id}`}>เบิกสินค้านี้</Link>}
    </Panel>}
  </AppShell>;
}
