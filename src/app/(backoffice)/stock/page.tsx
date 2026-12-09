import { Suspense } from "react";
import Link from "next/link";
import { requireStockStaff } from "@/lib/supabase/staff";
import { stockAccess } from "@/lib/stock/access";
import { PageSkeleton } from "@/app/(backoffice)/walkin/page-skeleton";
import { AppShell } from "@/app/(backoffice)/walkin/app-shell";
import { pageHeaderClass } from "@/components/page-header";
import { Panel, panelClass } from "@/components/panel";
import { stockWorkQueue } from "@/lib/stock/work-queue";
import { WorkQueueCard } from "./work-queue-card";

export const metadata = { title: "สต็อก · Taraville Group", robots: { index: false, follow: false } };
export default function StockPage() {
  return <Suspense fallback={<PageSkeleton />}><StockContent /></Suspense>;
}

// shortcut: only the screens that exist are listed; the stale / draft / recent panels, wait for bills and issues (B5+).
const cards = [
  { href: "/stock/projects", title: "โครงการ", text: "ไซต์ที่ใช้รับและเบิกวัสดุ" },
  { href: "/stock/catalog", title: "ข้อมูลหลัก", text: "สินค้า ผู้ขาย หน่วย และหมวดค่าใช้จ่าย" },
  { href: "/stock/on-hand", title: "ยอดคงเหลือ", text: "ของในคลังตอนนี้ และล็อตที่จะถูกเบิก" },
] as const;
// B6: issuing needs the issue grant (the RPC refuses otherwise).
const issueCard = { href: "/stock/issue", title: "เบิกสินค้า", text: "เบิกของจากคลังไปโครงการ ตัดจากล็อตเก่าสุดก่อน" } as const;
// B5a: bills need both the receive and the cost_view grant (the RPCs refuse otherwise).
const billsCard = { href: "/stock/bills", title: "บิลซื้อ", text: "บันทึกบิลของที่รับ เข้าคลังหรือลงต้นทุนโครงการ" } as const;
// Executive-only (B8): the same role check the RPCs make, via stock_access.
const executiveCards = [
  { href: "/stock/opening", title: "ยอดยกมา", text: "นับของในคลัง ณ วันสลับระบบ" },
  { href: "/stock/settings", title: "ตั้งค่าสต็อก", text: "วันสลับระบบและอัตรา VAT" },
] as const;

async function StockContent() {
  const { supabase, staff } = await requireStockStaff();
  const access = await stockAccess(supabase);
  // No ForbiddenNotice here: its back link would point a staff user at a page that sends them straight back.
  if (!access?.view) return <AppShell staff={staff}><Panel>
    <h1>สต็อก</h1>
    <p>ยังไม่ได้รับสิทธิ์งานสต็อก · ขอให้ผู้บริหารตั้งสิทธิ์ให้</p>
  </Panel></AppShell>;
  const queue = access.is_executive ? await stockWorkQueue(supabase) : null;
  return <AppShell staff={staff}>
    <div className={pageHeaderClass}><div><h1>สต็อก</h1><p>งานที่ทำได้ตามสิทธิ์ของคุณ</p></div></div>
    <div className="mt-6 grid gap-4 min-[641px]:grid-cols-2">
      {[...cards, ...(access.issue ? [issueCard] : []), ...(access.receive && access.cost_view ? [billsCard] : []), ...(access.is_executive ? executiveCards : [])].map(card => <Link key={card.href} href={card.href} prefetch={false} className={`${panelClass} block text-foreground no-underline hover:bg-muted`}>
        <h2 className="mb-1">{card.title}</h2><p className="m-0 text-muted-foreground">{card.text}</p>
      </Link>)}
    </div>
    {queue && queue.bills.length > 0 && <WorkQueueCard queue={queue} />}
  </AppShell>;
}
