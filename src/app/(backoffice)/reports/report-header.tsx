import type { ReactNode } from "react";
import Link from "next/link";
import { Download, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ReportTabs, type ReportTab } from "./report-tabs";

/** The title, the buttons and the tabs every report shares (ADR 0098). Only an Executive sees it. */
export function ReportHeader({ current, note, children }: { current: ReportTab; note: ReactNode; children?: ReactNode }) {
  return <div className="grid gap-3">
    <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
      <div className="grid min-w-0 gap-1"><h1 className="m-0 text-title font-bold">รายงาน</h1><div className="text-sm text-muted-foreground [&_p]:m-0">{note}</div></div>
      {children && <div className="flex flex-wrap items-center gap-2 max-md:w-full max-md:[&>*]:flex-1 max-md:[&>button:first-child]:basis-full">{children}</div>}
    </header>
    <ReportTabs current={current} />
  </div>;
}

export function OutputLinks({ csvHref, printHref }: { csvHref: string; printHref: string }) {
  return <>
    <Button asChild variant="outline"><a href={csvHref} download><Download aria-hidden="true" />ส่งออก CSV</a></Button>
    <Button asChild variant="outline"><Link href={printHref} prefetch={false}><Printer aria-hidden="true" />พิมพ์ / PDF</Link></Button>
  </>;
}
