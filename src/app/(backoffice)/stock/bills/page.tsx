import { Suspense } from "react";
import Link from "next/link";
import { Plus } from "lucide-react";
import { requireStockStaff } from "@/lib/supabase/staff";
import { stockAccess } from "@/lib/stock/access";
import { stockBills } from "@/lib/stock/bills";
import { stockProjects } from "@/lib/stock/projects";
import { PageSkeleton } from "@/app/(backoffice)/walkin/page-skeleton";
import { AppShell } from "@/app/(backoffice)/walkin/app-shell";
import { ForbiddenNotice } from "@/components/forbidden-notice";
import { pageHeaderClass } from "@/components/page-header";
import { noticeClass } from "@/components/notice";
import { primaryActionClass } from "@/components/action-link-styles";
import { NativeSelect } from "@/components/ui/native-select";
import { CostFilterForm } from "../../costs/cost-filter-form";
import { SearchBox } from "../search-box";
import { billTab, type BillTab } from "./bill-list";
import { BillTable } from "./bill-table";
import { DraftCards } from "./draft-cards";
import { canUseBills } from "./setup";

export const metadata = { title: "บิลซื้อ · Taraville Group", robots: { index: false, follow: false } };
type Search = { q?: string; month?: string; status?: string; vat?: string };
export default function BillsPage({ searchParams }: { searchParams: Promise<Search> }) {
  return <Suspense fallback={<PageSkeleton />}><Bills searchParams={searchParams} /></Suspense>;
}

const vats = [["all", "VAT: ทั้งหมด"], ["yes", "มี VAT"], ["no", "ไม่มี VAT"]] as const;
function monthOptions() {
  const now = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Bangkok" }));
  return Array.from({ length: 12 }, (_, index) => {
    const date = new Date(now.getFullYear(), now.getMonth() - index, 1);
    const value = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
    return { value, label: new Intl.DateTimeFormat("th-TH", { month: "long", year: "numeric" }).format(date) };
  });
}

async function Bills({ searchParams }: { searchParams: Promise<Search> }) {
  const query = await searchParams;
  const { supabase, staff } = await requireStockStaff();
  const access = await stockAccess(supabase);
  if (!canUseBills(access)) return <AppShell staff={staff}>
    <ForbiddenNotice need="ดูบิลซื้อได้เฉพาะผู้ที่ได้รับสิทธิ์งานสต็อก" ask="ต้องมีสิทธิ์ “ทำและยืนยันบิลซื้อ” และ “ดูต้นทุนและยอดเงินในบิลซื้อ” · ขอให้ผู้บริหารตั้งสิทธิ์ให้" backHref="/dashboard" backLabel="กลับหน้าหลัก" />
  </AppShell>;
  const months = monthOptions();
  const month = query.month === "all" ? null : months.some(item => item.value === query.month) ? query.month! : months[0].value;
  // shortcut: stock_bills returns the newest 500 of all months, so an older draft is missed; filter by state in the RPC before the bills get near that.
  const [data, every, projects] = await Promise.all([
    stockBills(supabase, { month: month ? `${month}-01` : null, search: query.q }), stockBills(supabase),
    stockProjects(supabase, { includeCancelled: true }),
  ]);
  if (!data || !every) return <AppShell staff={staff}><ForbiddenNotice need="ดูบิลซื้อได้เฉพาะผู้ที่ได้รับสิทธิ์งานสต็อก" ask="ขอให้ผู้บริหารตั้งสิทธิ์ให้" backHref="/dashboard" backLabel="กลับหน้าหลัก" /></AppShell>;
  const names = new Map((projects ?? []).flatMap(project => project.site_name ? [[project.code, project.site_name] as const] : []));
  const drafts = every.bills.filter(bill => bill.state === "draft");
  const tab = billTab(query.status);
  const vat = vats.some(([value]) => value === query.vat) ? query.vat! : "all";
  const hasVat = (mode: string | null) => mode === "included" || mode === "added";
  const filtered = data.bills.filter(bill => vat === "all" || (vat === "yes") === hasVat(bill.vat_mode));
  const href = (status: BillTab) => {
    const next = new URLSearchParams({ month: month ?? "all" });
    if (query.q) next.set("q", query.q);
    if (vat !== "all") next.set("vat", vat);
    if (status !== "confirmed") next.set("status", status);
    return `/stock/bills?${next}`;
  };
  return <AppShell staff={staff}>
    <div className={pageHeaderClass}>
      <div><h1>บิลซื้อ</h1><p>บิลของที่รับแล้ว ยืนยันแล้วของเข้าคลังหรือลงต้นทุนไซต์ทันที</p></div>
      <Link className={primaryActionClass} href="/stock/bills/new" prefetch={false}><Plus aria-hidden="true" />บันทึกบิลซื้อ</Link>
    </div>
    {!data.opening_confirmed && <p className={`${noticeClass} mt-4`}>ยังไม่ได้ยืนยันยอดยกมา ตอนนี้ยืนยันได้เฉพาะบิลที่ทุกรายการลงโครงการ บิลที่มีของเข้าคลังต้องรอผู้บริหารยืนยันยอดยกมาก่อน</p>}
    {drafts.length > 0 && <DraftCards drafts={drafts} names={names} />}
    <CostFilterForm path="/stock/bills" label="ค้นหาบิลซื้อ" keep={{ status: tab === "confirmed" ? undefined : tab }} className="mt-5 flex flex-wrap items-center gap-2">
      <SearchBox defaultValue={query.q ?? ""} placeholder="เลขที่ ผู้ขาย หรือเลขบิลผู้ขาย" />
      <NativeSelect name="month" aria-label="เดือน" defaultValue={month ?? "all"}>{months.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}<option value="all">ทุกเดือน</option></NativeSelect>
      <NativeSelect name="vat" aria-label="VAT" defaultValue={vat}>{vats.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</NativeSelect>
    </CostFilterForm>
    <div className="mt-3"><BillTable bills={filtered} tab={tab} names={names} href={href} /></div>
    <p className="mt-3 text-sm text-muted-foreground">บิลร่างยังไม่เข้าคลังและยังไม่ลงต้นทุน · บิลที่ยืนยันแล้วแก้ไม่ได้ ต้องให้ผู้บริหารยกเลิกบิลแล้วคีย์ใหม่</p>
  </AppShell>;
}
