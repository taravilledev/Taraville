"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { tabLinksClass } from "@/components/tab-links";
import { cn } from "@/lib/utils";

const TABS = [["/reports", "สรุปทั้งบริษัท"], ["/reports/bills", "ใบแจ้งชำระและใบเสร็จ"], ["/summary", "การเงินบ้านคุณภาพ"], ["/leads/report", "Lead"]] as const;
export type ReportTab = (typeof TABS)[number][0];

/** One row on a phone too: it scrolls sideways and starts at the open tab. */
export function ReportTabs({ current }: { current: ReportTab }) {
  const row = useRef<HTMLElement>(null);
  useEffect(() => {
    const open = row.current?.querySelector<HTMLElement>("[aria-current]");
    if (row.current && open) row.current.scrollLeft = open.offsetLeft - (row.current.clientWidth - open.offsetWidth) / 2;
  }, []);
  return <nav ref={row} aria-label="หัวข้อรายงาน" className={cn(tabLinksClass, "relative max-md:-mx-3.5 max-md:flex-nowrap max-md:gap-0 max-md:overflow-x-auto max-md:px-3.5 max-md:[&_a]:shrink-0 max-md:[&_a]:px-3")}>
    {TABS.map(([href, label]) => <Link key={href} href={href} prefetch={false} aria-current={href === current ? "page" : undefined}>{label}</Link>)}
  </nav>;
}
