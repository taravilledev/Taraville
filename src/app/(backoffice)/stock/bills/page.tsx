import { Suspense } from "react";
import Link from "next/link";
import { requireStockStaff } from "@/lib/supabase/staff";
import { stockAccess } from "@/lib/stock/access";
import { stockBills } from "@/lib/stock/bills";
import { billStateLabel, signedMoney, vatModeLabel } from "@/lib/stock/bill-labels";
import { formatThaiDate } from "@/lib/stock/opening-input";
import { PageSkeleton } from "@/app/(backoffice)/walkin/page-skeleton";
import { AppShell } from "@/app/(backoffice)/walkin/app-shell";
import { ForbiddenNotice } from "@/components/forbidden-notice";
import { pageHeaderClass } from "@/components/page-header";
import { Panel } from "@/components/panel";
import { Status } from "@/components/status";
import { noticeClass } from "@/components/notice";
import { primaryActionClass, secondaryActionClass, textActionClass } from "@/components/action-link-styles";
import { canUseBills } from "./setup";
import { Search } from "lucide-react";
import { BackLink } from "@/components/back-link";

export const metadata = { title: "บิลซื้อ · สต็อก · Taraville Group", robots: { index: false, follow: false } };
type Search = { q?: string; month?: string; status?: string; vat?: string };
export default function BillsPage({ searchParams }: { searchParams: Promise<Search> }) {
  return <Suspense fallback={<PageSkeleton />}><Bills searchParams={searchParams} /></Suspense>;
}

const statuses = [["all", "ทั้งหมด"], ["draft", "ร่าง"], ["confirmed", "ยืนยันแล้ว"], ["reversed", "ยกเลิกแล้ว"]] as const;
const vats = [["all", "ทั้งหมด"], ["yes", "มี VAT"], ["no", "ไม่มี VAT"]] as const;
const tone = { draft: "waiting", confirmed: "success", reversed: "inactive" } as const;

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
    <ForbiddenNotice need="ดูบิลซื้อได้เฉพาะผู้ที่ได้รับสิทธิ์งานสต็อก" ask="ต้องมีสิทธิ์ “ทำและยืนยันบิลซื้อ” และ “ดูต้นทุนและยอดเงินในบิลซื้อ” · ขอให้ผู้บริหารตั้งสิทธิ์ให้" backHref="/stock" backLabel="กลับหน้าสต็อก" />
  </AppShell>;
  const months = monthOptions();
  const month = query.month === "all" ? null : months.some(item => item.value === query.month) ? query.month! : months[0].value;
  const data = await stockBills(supabase, { month: month ? `${month}-01` : null, search: query.q });
  if (!data) return <AppShell staff={staff}><ForbiddenNotice need="ดูบิลซื้อได้เฉพาะผู้ที่ได้รับสิทธิ์งานสต็อก" ask="ขอให้ผู้บริหารตั้งสิทธิ์ให้" backHref="/stock" backLabel="กลับหน้าสต็อก" /></AppShell>;
  const status = statuses.some(([value]) => value === query.status) ? query.status! : "all";
  const vat = vats.some(([value]) => value === query.vat) ? query.vat! : "all";
  const hasVat = (mode: string | null) => mode === "included" || mode === "added";
  const byStatus = data.bills.filter(bill => hasVat(bill.vat_mode) ? vat !== "no" : vat !== "yes");
  const byVat = data.bills.filter(bill => status === "all" || bill.state === status);
  const shown = data.bills.filter(bill => (status === "all" || bill.state === status) && (vat === "all" || (vat === "yes") === hasVat(bill.vat_mode)));
  const href = (patch: Partial<Search>) => {
    const next = new URLSearchParams();
    const merged = { q: query.q, month: month ?? "all", status, vat, ...patch };
    for (const [key, value] of Object.entries(merged)) if (value && value !== "all") next.set(key, value);
    if (merged.month === "all") next.set("month", "all");
    return `/stock/bills?${next}`;
  };
  return <AppShell staff={staff}>
    <BackLink href="/stock">สต็อก</BackLink>
    <div className={`${pageHeaderClass} mt-2`}>
      <div><h1>บิลซื้อ</h1><p>บิลของที่รับแล้ว · ยืนยันแล้วของเข้าคลังหรือลงต้นทุนโครงการทันที</p></div>
      <Link className={primaryActionClass} href="/stock/bills/new" prefetch={false}>บันทึกบิลซื้อ</Link>
    </div>
    {!data.opening_confirmed && <p className={`${noticeClass} mt-4`}>ยังไม่ได้ยืนยันยอดยกมา ตอนนี้ยืนยันได้เฉพาะบิลที่ทุกรายการลงโครงการ บิลที่มีของเข้าคลังต้องรอผู้บริหารยืนยันยอดยกมาก่อน</p>}
    <Panel className="mt-6">
      <form method="get" className="mb-4 flex flex-wrap items-end gap-2">
        <label>ค้นหาบิลซื้อ <input name="q" defaultValue={query.q ?? ""} placeholder="เลขที่ ผู้ขาย หรือเลขบิลผู้ขาย" className="rounded-sm border px-2 py-1" /></label>
        <label>เดือน <select name="month" defaultValue={month ?? "all"} className="rounded-sm border px-2 py-1">
          {months.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}<option value="all">ทุกเดือน</option></select></label>
        <input type="hidden" name="status" value={status} /><input type="hidden" name="vat" value={vat} />
        <button className={secondaryActionClass} type="submit"><Search aria-hidden="true" />ค้นหา</button>
      </form>
      <div className="mb-2 flex flex-wrap gap-2" aria-label="สถานะ">
        {statuses.map(([value, label]) => <Link key={value} prefetch={false} href={href({ status: value })} className={status === value ? primaryActionClass : secondaryActionClass}>
          {label} ({byStatus.filter(bill => value === "all" || bill.state === value).length})</Link>)}
      </div>
      <div className="mb-4 flex flex-wrap gap-2" aria-label="VAT">
        {vats.map(([value, label]) => <Link key={value} prefetch={false} href={href({ vat: value })} className={vat === value ? primaryActionClass : secondaryActionClass}>
          {label} ({byVat.filter(bill => value === "all" || (value === "yes") === hasVat(bill.vat_mode)).length})</Link>)}
      </div>
      {shown.length === 0 ? <p className="text-muted-foreground">ไม่พบบิลที่ค้นหา</p> : <div className="overflow-x-auto"><table className="w-full text-sm">
        <thead><tr className="text-left"><th>เลขที่</th><th>วันที่บิล</th><th>ผู้ขาย · เลขบิลผู้ขาย</th><th>ปลายทาง</th><th>VAT</th><th>ยอดรวม</th><th>สถานะ</th><th>ผู้บันทึก</th></tr></thead>
        <tbody>{shown.map(bill => <tr key={bill.id} className="border-t align-top">
          <td className="py-2 pr-2"><Link className={textActionClass} prefetch={false} href={`/stock/bills/${bill.id}`}>{bill.number ?? "ร่าง · ยังไม่มีเลข"}</Link></td>
          <td className="py-2 pr-2">{bill.bill_date ? formatThaiDate(bill.bill_date) : "-"}</td>
          <td className="py-2 pr-2">{bill.supplier_name ?? "-"}<br /><span className="text-muted-foreground">{bill.supplier_bill_no ?? "-"}</span></td>
          <td className="py-2 pr-2">{[bill.warehouse_line_count > 0 ? `คลัง ${bill.warehouse_line_count} บรรทัด` : null, ...bill.project_codes].filter(Boolean).join(" · ") || "-"}</td>
          <td className="py-2 pr-2">{bill.vat_mode ? vatModeLabel[bill.vat_mode] : "-"}</td>
          <td className="py-2 pr-2">{bill.total_cents ? signedMoney(bill.total_cents) : "-"}</td>
          <td className="py-2 pr-2"><Status tone={tone[bill.state]}>{billStateLabel[bill.state]}</Status>
            {bill.duplicate_acknowledged && <p className="m-0 text-warn-ink">เลขบิลซ้ำ · ยืนยันแล้วว่าไม่ใช่บิลเดียวกัน</p>}</td>
          <td className="py-2">{bill.created_by_name ?? "-"}</td>
        </tr>)}</tbody>
      </table></div>}
      <p className="mt-4 text-muted-foreground">บิลร่างยังไม่เข้าคลังและยังไม่ลงต้นทุน · บิลที่ยืนยันแล้วแก้ไม่ได้ ต้องให้ผู้บริหารยกเลิกบิลแล้วคีย์ใหม่</p>
    </Panel>
  </AppShell>;
}
