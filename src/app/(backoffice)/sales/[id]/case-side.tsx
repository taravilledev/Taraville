import { Suspense, type ReactNode } from "react";
import Link from "next/link";
import { Phone } from "lucide-react";
import type { requireStaff } from "@/lib/supabase/staff";
import type { CaseMoney } from "@/lib/sales/case-money";
import type { loadCaseData } from "@/lib/sales/case-loader";
import type { SalesCase } from "@/lib/sales/models";
import { formatMoney } from "@/lib/sales/money";
import { formatDate } from "@/lib/sales/date";
import type { Reservation } from "@/lib/sales/reservation-models";
import { stockAccess } from "@/lib/stock/access";
import { stockProjectCost } from "@/lib/stock/project-cost";
import { stockProjects } from "@/lib/stock/projects";
import { SideCard, SideRows } from "@/components/detail-columns";
import { MoneyBar, moneyTones } from "@/components/money-bar";
import { Status, type StatusTone } from "@/components/status";
import { cn } from "@/lib/utils";

type Supabase = Awaited<ReturnType<typeof requireStaff>>["supabase"];
type Summary = Awaited<ReturnType<typeof loadCaseData>>["summary"];
const linkClass = "font-semibold text-primary";
const marked = (tone: string, label: string) => <span className="inline-flex items-center gap-2"><span aria-hidden="true" className={cn("size-2.5 rounded-[2px]", tone)} />{label}</span>;

function MoneyCard({ money, summary }: { money: CaseMoney; summary: Summary }) {
  const { due, transfer } = summary ?? {};
  return <SideCard title="เงินของโครงการ">
    <div><p className="text-xs text-muted-foreground">{money.label}</p>
      <p className="text-xl font-semibold tabular-nums">{money.value === null ? "ยังไม่ระบุ" : formatMoney(money.value)}</p>
      {money.parts && <p className="text-xs text-muted-foreground">ค่าก่อสร้าง {formatMoney(money.parts.construction)} + ค่าออกแบบ {formatMoney(money.parts.design)}</p>}</div>
    <MoneyBar className="h-2" received={BigInt(money.received)} due={BigInt(money.due)} rest={money.rest === null ? null : BigInt(money.rest)} />
    <SideRows rows={[
      [marked(moneyTones[0], "รับแล้ว"), formatMoney(money.received)],
      [marked(moneyTones[1], "ค้างชำระ"), <>{formatMoney(money.due)}
        {money.overdue !== "0" && <span className="block text-xs font-semibold text-danger-ink">เกินกำหนด {formatMoney(money.overdue)}</span>}</>],
      ...(money.rest === null ? [] : [[marked(moneyTones[2], money.restLabel), formatMoney(money.rest)] as [ReactNode, ReactNode]]),
    ]} />
    {due && <p className="text-xs text-muted-foreground">ถัดไป {due.label} {formatMoney(due.cents)}{due.date && ` ภายใน ${formatDate(due.date)}`}</p>}
    {transfer && <div className="border-t pt-3"><SideRows rows={[["ค่าใช้จ่ายวันโอน", formatMoney(transfer.total)], ["ค้าง", formatMoney(transfer.outstanding)]]} />
      <p className="mt-1! text-xs text-muted-foreground">แยกจากราคาบ้าน</p></div>}
    {money.pending !== "0" && <p className="rounded-sm bg-warn-tint px-3 py-2 text-xs text-warn-ink">เงินรอยืนยัน {formatMoney(money.pending)} ยังไม่นับเป็นเงินรับ</p>}
  </SideCard>;
}

// A draft does not hold its plot, so another project may have taken it.
function plotState(status: SalesCase["status"], reservation: Reservation | null): [StatusTone, string] | null {
  if (!reservation) return null;
  if (reservation.active) return ["success", status === "completed" ? "ขายแล้ว" : "จองแล้ว กันให้โครงการนี้"];
  if (status !== "draft") return null;
  return reservation.is_taken ? ["fix", "ไม่ว่าง โครงการอื่นจองแล้ว"] : ["waiting", "ว่าง ร่างยังไม่กันแปลง"];
}

/** Money spent on the building site, for readers who may see stock cost. A failed read leaves the card out: the project page does not need it. */
async function SiteCard({ supabase, sale, projectId }: { supabase: Supabase; sale: SalesCase; projectId: string }) {
  const access = await stockAccess(supabase).catch(() => null);
  if (!access?.cost_view) return null;
  const [cost, projects] = await Promise.all([stockProjectCost(supabase, projectId), stockProjects(supabase, { search: sale.code, includeCancelled: true }).catch(() => null)]);
  if (!cost) return null;
  const site = projects?.find(project => project.id === projectId);
  return <SideCard title="ไซต์ก่อสร้าง">
    <SideRows rows={[["ไซต์", site?.site_name || "ยังไม่ได้ตั้งชื่อ"], ["จ่ายไปแล้ว", formatMoney(cost.totals.paid_cents)], ["ยังไม่จ่าย", formatMoney(cost.totals.unpaid_cents)]]} />
    <Link className={linkClass} href={`/stock/projects/${projectId}`} prefetch={false}>ดูค่าใช้จ่ายของไซต์</Link>
  </SideCard>;
}

/** What people look up on a project whichever tab is open: its money, its customer, and its plot or building site. */
export function CaseSide({ supabase, sale, money, summary, house, reservation }: {
  supabase: Supabase; sale: SalesCase; money: CaseMoney | null; summary: Summary; house: string | null; reservation: Reservation | null;
}) {
  const plot = plotState(sale.status, reservation);
  const phone = sale.customer_snapshot?.phone;
  return <>
    {money && <MoneyCard money={money} summary={summary} />}
    <SideCard title="ลูกค้า">
      <Link className={linkClass} href={`/leads/${sale.lead_id}`} prefetch={false}>{sale.customer_name}</Link>
      {phone && <p className="flex items-center gap-2 text-md font-semibold tabular-nums"><Phone aria-hidden="true" className="size-4 text-primary" />{phone}</p>}
      <SideRows rows={[["ผู้รับผิดชอบงาน", sale.responsible_name]]} />
    </SideCard>
    {sale.brand === "TARAVILLE" && sale.unit_label && <SideCard title="บ้านและแปลง">
      <SideRows rows={[["แปลง", sale.unit_label], ...(house ? [["แบบบ้าน", house] as [string, string]] : [])]} />
      {plot && <div><Status tone={plot[0]}>{plot[1]}</Status></div>}
    </SideCard>}
    {sale.brand === "BAAN_KUNAPAP" && sale.project_id && <Suspense fallback={null}><SiteCard supabase={supabase} sale={sale} projectId={sale.project_id} /></Suspense>}
  </>;
}
