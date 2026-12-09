import { Suspense } from "react";
import Link from "next/link";
import { requireStockStaff } from "@/lib/supabase/staff";
import { stockAccess } from "@/lib/stock/access";
import { LEGACY_PAGE_SIZE, stockLegacyItems } from "@/lib/stock/legacy";
import { LEGACY_SORTS, legacyHref, parseLegacyParams, type LegacyKind, type LegacyParams } from "@/lib/stock/legacy-params";
import { PageSkeleton } from "@/app/(backoffice)/walkin/page-skeleton";
import { AppShell } from "@/app/(backoffice)/walkin/app-shell";
import { ForbiddenNotice } from "@/components/forbidden-notice";
import { pageHeaderClass } from "@/components/page-header";
import { Panel } from "@/components/panel";
import { tabLinksClass } from "@/components/tab-links";
import { Input } from "@/components/ui/input";
import { buttonVariants } from "@/components/ui/button";
import { primaryActionClass, secondaryActionClass, textActionClass } from "@/components/action-link-styles";
import { LegacyList } from "./legacy-list";

export const metadata = { title: "ของจากระบบเก่า · ข้อมูลหลัก · สต็อก · Taraville Group", robots: { index: false, follow: false } };
type Params = Promise<Record<string, string | string[] | undefined>>;
export default function LegacyPage({ searchParams }: { searchParams: Params }) {
  return <Suspense fallback={<PageSkeleton />}><Legacy searchParams={searchParams} /></Suspense>;
}

const kindLabel = { product: "สินค้า", supplier: "ผู้ขาย" } as const;
const sortLabel = { most_bought: "ซื้อบ่อยสุด", recent: "ซื้อล่าสุด", name: "ชื่อ" } as const;
const pageLinkClass = "inline-flex min-h-(--tap-min) items-center px-3 text-primary no-underline";
const forbidden = <ForbiddenNotice need="เลือกของจากระบบเก่าได้เฉพาะผู้ที่ได้รับสิทธิ์เพิ่มสินค้าหรือผู้ขาย" ask="ขอให้ผู้บริหารตั้งสิทธิ์ให้" backHref="/stock/catalog" backLabel="กลับหน้าข้อมูลหลัก" />;

async function Legacy({ searchParams }: { searchParams: Params }) {
  const { supabase, staff } = await requireStockStaff();
  const access = await stockAccess(supabase);
  const kinds: LegacyKind[] = [...(access?.product_maintain ? ["product" as const] : []), ...(access?.supplier_maintain ? ["supplier" as const] : [])];
  if (!access || kinds.length === 0) return <AppShell staff={staff}>{forbidden}</AppShell>;
  const raw = await searchParams;
  let params = parseLegacyParams(Object.fromEntries(Object.entries(raw).map(([key, value]) => [key, Array.isArray(value) ? value[0] : value])), kinds);
  let data = await stockLegacyItems(supabase, params);
  // A stale link past the last page shows the last page instead of nothing.
  if (data && data.rows.length === 0 && data.total_count > 0 && params.page > 1) {
    params = { ...params, page: Math.ceil(data.total_count / LEGACY_PAGE_SIZE) };
    data = await stockLegacyItems(supabase, params);
  }
  if (!data) return <AppShell staff={staff}>{forbidden}</AppShell>;
  const { counts } = data;
  const pageCount = Math.max(1, Math.ceil(data.total_count / LEGACY_PAGE_SIZE));
  const first = data.total_count === 0 ? 0 : (params.page - 1) * LEGACY_PAGE_SIZE + 1;
  const empty = counts.undecided + counts.imported + counts.skipped === 0 && !params.search;
  const pills = [
    { status: "undecided", label: `ยังไม่ตัดสินใจ (${counts.undecided.toLocaleString("th-TH")})` },
    { status: "imported", label: `เอามาแล้ว (${counts.imported.toLocaleString("th-TH")})` },
    { status: "skipped", label: `ไม่เอา (${counts.skipped.toLocaleString("th-TH")})` },
    { status: "all", label: "ทั้งหมด" },
  ] as const;
  return <AppShell staff={staff}>
    <Link className={textActionClass} href="/stock/catalog" prefetch={false}>← ข้อมูลหลัก</Link>
    <div className={`${pageHeaderClass} mt-2`}><div><h1>ของจากระบบเก่า</h1><p>เลือกสินค้าและผู้ขายจากระบบเก่าที่ยังใช้อยู่ แล้วกด “เอามา” เพื่อเพิ่มเข้าข้อมูลหลัก ที่ไม่ใช้กด “ไม่เอา”</p></div></div>
    {kinds.length > 1 && <nav className={`${tabLinksClass} mt-6`} aria-label="ประเภทรายการ">
      {kinds.map(kind => <Link key={kind} href={legacyHref(params, { kind, status: "undecided", sort: "most_bought", search: "", left: false, page: 1 })} prefetch={false} aria-current={kind === params.kind ? "page" : undefined}>{kindLabel[kind]}</Link>)}
    </nav>}
    {empty ? <Panel className="mt-6"><p className="m-0 text-muted-foreground">ยังไม่มีข้อมูลจากระบบเก่า</p></Panel> : <>
      <form className="mt-6 flex flex-wrap items-center gap-2" role="search" action="/stock/catalog/legacy">
        <input type="hidden" name="kind" value={params.kind} /><input type="hidden" name="status" value={params.status} />
        {params.left && <input type="hidden" name="left" value="1" />}
        <Input className="min-w-0 flex-1 basis-60" name="q" defaultValue={params.search} maxLength={200} aria-label={params.kind === "product" ? "ค้นหาชื่อสินค้า" : "ค้นหาชื่อหรือเลขผู้เสียภาษี"}
          placeholder={params.kind === "product" ? "ค้นหาชื่อสินค้า" : "ค้นหาชื่อหรือเลขผู้เสียภาษี"} />
        <label className="flex items-center gap-2">เรียงตาม
          <select name="sort" defaultValue={params.sort} className="min-h-(--control-h) rounded-sm border bg-background px-2">
            {LEGACY_SORTS.map(sort => <option key={sort} value={sort}>{sortLabel[sort]}</option>)}
          </select></label>
        <button type="submit" className={buttonVariants({ variant: "outline", size: "auto" })}>ค้นหา</button>
      </form>
      <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="สถานะ">
        {pills.map(pill => <Link key={pill.status} prefetch={false} href={legacyHref(params, { status: pill.status, page: 1 })}
          className={pill.status === params.status ? primaryActionClass : secondaryActionClass} aria-current={pill.status === params.status ? "true" : undefined}>{pill.label}</Link>)}
      </div>
      {params.kind === "product" && (counts.left > 0 || params.left) && <p className="mt-3 mb-0 flex flex-wrap items-center gap-2 text-sm">
        {/* A hint for the opening count only: the old system issued most purchases straight to a job, and its data stops mid-October 2026. */}
        <Link prefetch={false} href={legacyHref(params, { left: !params.left, page: 1 })} aria-pressed={params.left}
          className={params.left ? primaryActionClass : secondaryActionClass}>เฉพาะที่ระบบเก่าบันทึกว่ายังเหลือ ({counts.left.toLocaleString("th-TH")})</Link>
        <span className="text-muted-foreground">ตัวเลขจากระบบเก่า (ข้อมูลถึงกลาง ต.ค. 2569) ใช้เตรียมนับของเท่านั้น ยอดยกมาต้องมาจากการนับจริง</span>
      </p>}
      <Panel className="mt-4 min-w-0">
        {data.rows.length === 0 ? <p className="m-0 text-muted-foreground">{params.search ? `ไม่พบ${kindLabel[params.kind]}ที่ค้นหา` : "ไม่มีรายการในหมวดนี้"}</p>
          : <LegacyList key={data.rows.map(row => `${row.id}${row.decision ?? ""}`).join()} kind={params.kind} rows={data.rows} params={params satisfies LegacyParams} />}
      </Panel>
      {data.total_count > 0 && <div className="my-6 flex flex-col items-center gap-2">
        <p className="m-0 text-sm text-muted-foreground">แสดง {first.toLocaleString("th-TH")}–{Math.min(data.total_count, first + data.rows.length - 1).toLocaleString("th-TH")} จาก {data.total_count.toLocaleString("th-TH")}</p>
        {pageCount > 1 && <nav className="flex flex-wrap items-center justify-center gap-2" aria-label="เปลี่ยนหน้ารายการ">
          {params.page > 1 && <Link href={legacyHref(params, { page: params.page - 1 })} prefetch={false} className={pageLinkClass}>← ก่อนหน้า</Link>}
          <span aria-current="page" className="font-bold">หน้า {params.page} / {pageCount}</span>
          {params.page < pageCount && <Link href={legacyHref(params, { page: params.page + 1 })} prefetch={false} className={pageLinkClass}>ถัดไป →</Link>}
        </nav>}
      </div>}
    </>}
  </AppShell>;
}
