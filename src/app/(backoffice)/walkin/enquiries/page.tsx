import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { randomUUID } from "node:crypto";
import { requireStaff } from "@/lib/supabase/staff";
import { saleOwners } from "@/lib/walkin/queries";
import { handlerCandidates, webEnquiries } from "@/lib/walkin/enquiry-queries";
import { tabLinksClass } from "@/components/tab-links";
import { AppShell } from "../app-shell";
import { PageSkeleton } from "../page-skeleton";
import { walkinTitleClass } from "../walkin-form-styles";
import { EnquiryList } from "./enquiry-list";

export const metadata: Metadata = {
  title: "เรื่องจากเว็บไซต์ · Taraville Group", robots: { index: false, follow: false },
};
type Props = { searchParams: Promise<{ closed?: string | string[] }> };

export default function EnquiriesPage(props: Props) {
  return <Suspense fallback={<PageSkeleton />}><EnquiriesContent {...props} /></Suspense>;
}

async function EnquiriesContent({ searchParams }: Props) {
  const session = await requireStaff();
  const { staff } = session;
  const includeClosed = (await searchParams).closed === "1";
  const isExecutive = staff.role === "executive";
  const [{ items }, handlers, owners] = await Promise.all([
    webEnquiries(session, includeClosed),
    isExecutive ? handlerCandidates(session) : Promise.resolve([]),
    isExecutive ? saleOwners(session) : Promise.resolve([])]);
  // One id per row from the server render: a retried or double-clicked convert replays the same Lead (walk-in does the same per form).
  const requestIds = Object.fromEntries(items.map(item => [item.id, randomUUID()]));
  return <AppShell staff={staff}>
    <header className="mb-6 grid gap-2">
      <h1 className={walkinTitleClass}>เรื่องจากเว็บไซต์</h1>
      <p className="m-0 text-sm text-muted-foreground">ผู้สนใจที่กรอกแบบฟอร์ม “ขอให้ติดต่อกลับ” บนเว็บไซต์ · กดรับเรื่องก่อนติดต่อ แล้วสร้างเป็น Lead เมื่อคุยกับลูกค้าแล้ว</p>
    </header>
    <nav aria-label="กรองเรื่อง" className={`${tabLinksClass} mb-4`}>
      <Link href="/walkin/enquiries" prefetch={false} aria-current={includeClosed ? undefined : "page"}>ที่ยังเปิดอยู่</Link>
      <Link href="/walkin/enquiries?closed=1" prefetch={false} aria-current={includeClosed ? "page" : undefined}>รวมที่ปิดแล้ว</Link>
    </nav>
    {items.length ? <EnquiryList items={items} staff={staff} handlers={handlers} owners={owners} requestIds={requestIds} />
      : <p role="status" className="rounded-lg border bg-card p-6 text-muted-foreground">{includeClosed ? "ยังไม่มีเรื่องจากเว็บไซต์" : "ไม่มีเรื่องที่รอดำเนินการ"}</p>}
  </AppShell>;
}
