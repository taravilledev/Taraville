"use client";

import { useEffect, useRef, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { monthLabel, shiftMonth, type MonthlyReport } from "@/lib/walkin/monthly-report";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import styles from "./report.module.css";

type Props = {
  month: string;
  latestMonth: string;
  brand?: MonthlyReport["leads"][number]["brand"];
  owner?: string;
  owners: MonthlyReport["owners"];
  isSale: boolean;
};

export function ReportControls({ month, latestMonth, brand, owner, owners, isSale }: Props) {
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    const monthSelect = form.current?.querySelector<HTMLSelectElement>('select[name="month"]');
    const brandSelect = form.current?.querySelector<HTMLSelectElement>('select[name="brand"]');
    const ownerSelect = form.current?.querySelector<HTMLSelectElement>('select[name="owner"]');
    if (monthSelect) monthSelect.value = month;
    if (brandSelect) brandSelect.value = brand ?? "";
    if (ownerSelect) ownerSelect.value = owner ?? "";
  }, [month, brand, owner]);

  function apply(filters: HTMLFormElement) {
    const params = new URLSearchParams();
    for (const [key, value] of new FormData(filters)) {
      if (typeof value === "string" && value) params.set(key, value);
    }
    startTransition(() => router.replace(`/leads/report?${params}`, { scroll: false }));
  }
  function step(by: number) {
    const select = form.current?.querySelector<HTMLSelectElement>('select[name="month"]');
    if (!select || !form.current) return;
    select.value = shiftMonth(month, by);
    apply(form.current);
  }
  // Five years back, and the month in the address even when it is older.
  const months = Array.from({ length: 60 }, (_, index) => shiftMonth(latestMonth, -index));
  if (!months.includes(month)) months.push(month);

  return <form ref={form} className={`flex flex-wrap items-center gap-2 ${styles.noPrint}`} method="get" action="/leads/report"
    onChange={event => apply(event.currentTarget)}
    onSubmit={event => { event.preventDefault(); apply(event.currentTarget); }}>
    <div className="flex items-center gap-1">
      <Button type="button" variant="outline" size="icon" aria-label="เดือนก่อนหน้า" onClick={() => step(-1)}><ChevronLeftIcon aria-hidden="true" /></Button>
      <NativeSelect aria-label="เดือน" name="month" wrapperClassName="w-44" defaultValue={month}>
        {months.map(value => <option key={value} value={value}>{monthLabel(value)}</option>)}
      </NativeSelect>
      <Button type="button" variant="outline" size="icon" aria-label="เดือนถัดไป" disabled={month >= latestMonth} onClick={() => step(1)}><ChevronRightIcon aria-hidden="true" /></Button>
    </div>
    <NativeSelect aria-label="แบรนด์" name="brand" wrapperClassName="w-44" defaultValue={brand ?? ""}>
      <option value="">ทั้งสองแบรนด์</option><option value="TARAVILLE">ธาราวิลล์</option><option value="BAAN_KUNAPAP">บ้านคุณภาพ</option>
    </NativeSelect>
    {!isSale && <NativeSelect aria-label="ผู้ดูแล" name="owner" wrapperClassName="w-44" defaultValue={owner ?? ""}>
      <option value="">ผู้ดูแล: ทุกคน</option>{owners.map(item => <option key={item.id} value={item.id}>ผู้ดูแล: {item.name}</option>)}
    </NativeSelect>}
    <span className="self-center text-sm text-muted-foreground" role="status">{isPending ? "กำลังโหลดรายงาน…" : ""}</span>
  </form>;
}
