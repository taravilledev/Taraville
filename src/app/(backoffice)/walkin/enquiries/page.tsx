import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { randomUUID } from "node:crypto";
import { requireStaff } from "@/lib/supabase/staff";
import { saleOwners } from "@/lib/walkin/queries";
import { handlerCandidates, webEnquiries } from "@/lib/walkin/enquiry-queries";
import { daysSince } from "@/lib/walkin/lead-list";
import { ListDetail } from "@/components/list-detail";
import { Status } from "@/components/status";
import { TabCount, tabLinksClass } from "@/components/tab-links";
import { AppShell } from "../app-shell";
import { PageSkeleton } from "../page-skeleton";
import { walkinTitleClass } from "../walkin-form-styles";
import { EnquiryList } from "./enquiry-list";
import { enquiryPill } from "./enquiry-pill";

export const metadata: Metadata = {
  title: "เรื่องจากเว็บไซต์ · Taraville Group", robots: { index: false, follow: false },
};
type Props = { searchParams: Promise<{ closed?: string | string[]; id?: string | string[] }> };

export default function EnquiriesPage(props: Props) {
  return <Suspense fallback={<PageSkeleton />}><EnquiriesContent {...props} /></Suspense>;
}

async function EnquiriesContent({ searchParams }: Props) {
  const session = await requireStaff();
  const { staff } = session;
  const { closed, id } = await searchParams;
  const includeClosed = closed === "1";
  const isExecutive = staff.role === "executive";
  // Two reads for the two tab numbers: the list stops at the newest 200, so filtering the full read could drop an old open one.
  const [open, all, handlers, owners] = await Promise.all([
    webEnquiries(session, false), webEnquiries(session, true),
    isExecutive ? handlerCandidates(session) : Promise.resolve([]),
    isExecutive ? saleOwners(session) : Promise.resolve([])]);
  const { items } = includeClosed ? all : open;
  const picked = items.find(item => item.id === id);
  const shown = picked ?? items[0];
  const listHref = includeClosed ? "/walkin/enquiries?closed=1" : "/walkin/enquiries";
  // One id per row from the server render: a retried or double-clicked convert replays the same Lead (walk-in does the same per form).
  const requestIds = Object.fromEntries(items.map(item => [item.id, randomUUID()]));
  return <AppShell staff={staff}>
    <header className="mb-6 grid gap-1">
      <h1 className={walkinTitleClass}>เรื่องจากเว็บไซต์</h1>
      <p className="m-0 text-sm text-muted-foreground">คนที่กรอกแบบฟอร์มขอให้ติดต่อกลับ</p>
    </header>
    <nav aria-label="กรองเรื่อง" className={`${tabLinksClass} mb-5`}>
      <Link href="/walkin/enquiries" prefetch={false} aria-current={includeClosed ? undefined : "page"}>ที่ยังเปิดอยู่<TabCount>{open.items.length}</TabCount></Link>
      <Link href="/walkin/enquiries?closed=1" prefetch={false} aria-current={includeClosed ? "page" : undefined}>รวมที่ปิดแล้ว<TabCount>{all.items.length}</TabCount></Link>
    </nav>
    {shown ? <ListDetail isPicked={!!picked} backHref={listHref} backLabel="กลับไปรายการ"
      list={<ul className="m-0 list-none overflow-hidden rounded-lg border bg-card p-0 [&>li+li]:border-t">
        {items.map(item => {
          const pill = enquiryPill(item, daysSince(item.submitted_at));
          return <li key={item.id}>
            <Link href={`${listHref}${includeClosed ? "&" : "?"}id=${item.id}`} prefetch={false} scroll={false} aria-current={item.id === shown.id ? "true" : undefined}
              className="grid gap-1 px-4 py-3 text-sm text-foreground no-underline hover:bg-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary aria-[current]:bg-primary-tint">
              <span className="flex items-center justify-between gap-2"><b className="min-w-0 truncate">{item.full_name}</b><span className="shrink-0"><Status tone={pill.tone}>{pill.text}</Status></span></span>
              <span className="truncate text-muted-foreground">{item.message || "ไม่มีข้อความ"}</span>
            </Link>
          </li>;
        })}
      </ul>}
      detail={<EnquiryList items={items} picked={shown} staff={staff} handlers={handlers} owners={owners} requestIds={requestIds} />} />
      : <p role="status" className="rounded-lg border bg-card p-6 text-muted-foreground">{includeClosed ? "ยังไม่มีเรื่องจากเว็บไซต์" : "ไม่มีเรื่องที่รอดำเนินการ"}</p>}
  </AppShell>;
}
