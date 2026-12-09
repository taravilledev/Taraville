import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireStockStaff } from "@/lib/supabase/staff";
import { stockAccess } from "@/lib/stock/access";
import { stockSlip } from "@/lib/stock/issue";
import { signedMoney } from "@/lib/stock/bill-labels";
import { PageSkeleton } from "@/app/(backoffice)/walkin/page-skeleton";
import { AppShell } from "@/app/(backoffice)/walkin/app-shell";
import { ForbiddenNotice } from "@/components/forbidden-notice";
import { pageHeaderClass } from "@/components/page-header";
import { Panel } from "@/components/panel";
import { noticeClass } from "@/components/notice";
import { textActionClass } from "@/components/action-link-styles";
import { ReverseForm } from "../../reverse-form";
import { reverseIssue } from "../actions";
import { PrintButton } from "./print-button";

export const metadata = { title: "ใบเบิก · สต็อก · Taraville Group", robots: { index: false, follow: false } };
export default function SlipPage({ params }: { params: Promise<{ id: string }> }) {
  return <Suspense fallback={<PageSkeleton />}><SlipContent params={params} /></Suspense>;
}

// Paper: hide the shell chrome (skip link, sidebar, footer) and everything marked no-print; the signature line shows only on paper.
const printCss = `@media print {
  [data-slot="app-shell"] > :not(:has(#main-content)), [data-slot="app-shell"] footer, .no-print { display: none !important; }
  [data-slot="app-shell"] { display: block; background: white; }
}`;
const stamp = (value: string) => new Intl.DateTimeFormat("th-TH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Bangkok" }).format(new Date(value));

async function SlipContent({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, staff } = await requireStockStaff();
  const access = await stockAccess(supabase);
  if (!access?.view) return <AppShell staff={staff}>
    <ForbiddenNotice need="ดูใบเบิกได้เฉพาะผู้ที่ได้รับสิทธิ์งานสต็อก" ask="ขอให้ผู้บริหารตั้งสิทธิ์ให้" backHref="/stock" backLabel="กลับหน้าสต็อก" />
  </AppShell>;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const slip = await stockSlip(supabase, id);
  if (!slip) notFound();
  const where = slip.site_name ? `${slip.project_code} · ${slip.site_name}` : slip.project_code;
  const plots = [...new Set(slip.lines.map(line => line.plot_name).filter(Boolean))];
  const cost = Boolean(slip.totals);
  return <AppShell staff={staff}>
    <style>{printCss}</style>
    <Link className={`${textActionClass} no-print`} href="/stock" prefetch={false}>← หน้าหลักสต็อก</Link>
    <div className={`${pageHeaderClass} mt-2`}>
      <div><h1>{slip.number}</h1>
        <p>{slip.source === "bill" ? `ใบเบิกอัตโนมัติจากบิล ${slip.bill_number ?? "-"} · ${where}` : `ใบเบิกจากคลัง · ${where}`}</p></div>
      <div className="no-print"><PrintButton /></div>
    </div>
    {slip.reversed_at && <p className={`${noticeClass} mt-4`}>{slip.source === "bill"
      ? `กลับรายการพร้อมบิล ${slip.bill_number ?? "-"} · ${stamp(slip.reversed_at)} โดย ${slip.reversed_by_name ?? "-"} · เหตุผล: ${slip.reversal_reason ?? "-"}`
      : `กลับรายการแล้ว · ${stamp(slip.reversed_at)} โดย ${slip.reversed_by_name ?? "-"} · เหตุผล: ${slip.reversal_reason ?? "-"} · ของคืนเข้าล็อตเดิม และหักต้นทุนออกแล้ว`}</p>}
    {slip.source === "bill" && !slip.reversed_at && <p className="no-print mt-4 text-sm text-muted-foreground">ใบเบิกอัตโนมัติกลับรายการพร้อมบิล {slip.bill_id
      ? <Link className={textActionClass} prefetch={false} href={`/stock/bills/${slip.bill_id}`}>{slip.bill_number}</Link> : "-"}</p>}
    {slip.can_reverse && <ReverseForm id={slip.id} title={`กลับรายการใบเบิก ${slip.number}`} action={reverseIssue}>
      <p className="m-0">ของจะคืนเข้าล็อตเดิมและหักต้นทุนออกจาก {where} · เลขที่เดิมยังอยู่ในประวัติ</p>
    </ReverseForm>}
    <Panel className="mt-6">
      <p className="m-0 text-sm text-muted-foreground">{plots.length > 0 ? `แปลง ${plots.join(", ")} · ` : ""}{stamp(slip.created_at)} · {slip.created_by_name ?? "-"}</p>
      {slip.note && <p className="mt-2">หมายเหตุ: {slip.note}</p>}
      <div className="mt-4 overflow-x-auto"><table className="w-full text-sm">
        <thead><tr className="text-left"><th>รายการ</th><th>จำนวน</th>{cost && <><th>ก่อน VAT</th><th>VAT</th></>}</tr></thead>
        <tbody>{slip.lines.map(line => <tr key={line.line_no} className="border-t align-top">
          <td className="py-2 pr-2">{line.product_name}<span className="block text-muted-foreground">ล็อต {line.lot_doc_number ?? "-"}</span></td>
          <td className="py-2 pr-2">{Number(line.quantity).toFixed(line.qty_decimals)} {line.unit_label}</td>
          {cost && <><td className="py-2 pr-2">{line.pre_vat_cents ? signedMoney(line.pre_vat_cents) : "-"}</td><td className="py-2">{line.vat_cents ? signedMoney(line.vat_cents) : "-"}</td></>}
        </tr>)}</tbody>
      </table></div>
      {slip.totals && <p className="mt-3 font-medium">รวมก่อน VAT {signedMoney(slip.totals.pre_vat_cents)} · VAT {signedMoney(slip.totals.vat_cents)}</p>}
      <p className="mt-16 hidden print:block">ผู้เบิก ____________________ ผู้รับของ ____________________</p>
    </Panel>
  </AppShell>;
}
