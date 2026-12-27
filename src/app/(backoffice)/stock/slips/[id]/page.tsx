import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireStockStaff } from "@/lib/supabase/staff";
import { stockAccess } from "@/lib/stock/access";
import { stockBill } from "@/lib/stock/bills";
import { stockSlip } from "@/lib/stock/issue";
import { signedMoney } from "@/lib/stock/bill-labels";
import { plotLabel } from "@/lib/stock/unit-price";
import { PageSkeleton } from "@/app/(backoffice)/walkin/page-skeleton";
import { AppShell } from "@/app/(backoffice)/walkin/app-shell";
import { ForbiddenNotice } from "@/components/forbidden-notice";
import { pageHeaderClass } from "@/components/page-header";
import { Panel } from "@/components/panel";
import { noticeClass } from "@/components/notice";
import { Status } from "@/components/status";
import { primaryActionClass, textActionClass } from "@/components/action-link-styles";
import { ReverseForm } from "../../reverse-form";
import { canUseBills } from "../../bills/setup";
import { reverseIssue } from "../actions";
import { slipHref } from "../slip-href";
import { PrintButton } from "./print-button";
import { BackLink } from "@/components/back-link";

export const metadata = { title: "ใบเบิก · Taraville Group", robots: { index: false, follow: false } };
type Props = { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };
export default function SlipPage(props: Props) {
  return <Suspense fallback={<PageSkeleton />}><SlipContent {...props} /></Suspense>;
}

// Paper: hide the shell chrome (skip link, sidebar, footer) and everything marked no-print; the signature line shows only on paper.
const printCss = `@media print {
  [data-slot="app-shell"] > :not(:has(#main-content)), [data-slot="app-shell"] footer, .no-print { display: none !important; }
  [data-slot="app-shell"] { display: block; background: white; }
}`;
const isUuid = (value: unknown): value is string => z.uuid().safeParse(value).success;
const stamp = (value: string) => new Intl.DateTimeFormat("th-TH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Bangkok" }).format(new Date(value));

async function SlipContent({ params, searchParams }: Props) {
  const { id } = await params;
  const query = await searchParams;
  const { supabase, staff } = await requireStockStaff();
  const access = await stockAccess(supabase);
  if (!access?.view) return <AppShell staff={staff}>
    <ForbiddenNotice need="ดูใบเบิกได้เฉพาะผู้ที่ได้รับสิทธิ์งานสต็อก" ask="ขอให้ผู้บริหารตั้งสิทธิ์ให้" backHref="/dashboard" backLabel="กลับหน้าหลัก" />
  </AppShell>;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const slip = await stockSlip(supabase, id);
  if (!slip) notFound();
  const where = slip.site_name ? `${slip.project_code} · ${slip.site_name}` : slip.project_code;
  const plots = [...new Set(slip.lines.flatMap(line => line.plot_name || []))];
  const cost = Boolean(slip.totals);
  const items = slip.lines.map(line => `${line.product_name} ${Number(line.quantity).toFixed(line.qty_decimals)} ${line.unit_label}`);
  const total = slip.totals && signedMoney((BigInt(slip.totals.pre_vat_cents) + BigInt(slip.totals.vat_cents)).toString());
  // `?bill=` comes from a bill that cannot be cancelled before this slip is; `next` holds the other slips in the way.
  const asked = isUuid(query.bill) && canUseBills(access) ? await stockBill(supabase, query.bill) : null;
  const bill = asked?.state === "confirmed" && slip.lines.some(line => line.lot_doc_number === asked.number) ? asked : null;
  const next = typeof query.next === "string" ? query.next.split(",").filter(isUuid) : [];
  return <AppShell staff={staff}>
    <style>{printCss}</style>
    <BackLink className="no-print" href="/stock/on-hand">ของในคลัง</BackLink>
    <div className={`${pageHeaderClass} mt-2`}>
      <div><h1 className="flex flex-wrap items-center gap-3">{slip.number}{slip.reversed_at && <Status tone="inactive">ยกเลิกแล้ว</Status>}</h1>
        <p>{slip.source === "bill" ? `ใบเบิกอัตโนมัติจากบิล ${slip.bill_number ?? "-"} · ${where}` : `ใบเบิกจากคลัง · ${where}`}</p></div>
      <div className="no-print"><PrintButton /></div>
    </div>
    {slip.reversed_at && <p className={`${noticeClass} mt-4`}>{slip.source === "bill"
      ? `ยกเลิกพร้อมบิล ${slip.bill_number ?? "-"} เมื่อ ${stamp(slip.reversed_at)} โดย ${slip.reversed_by_name ?? "-"} เหตุผล: ${slip.reversal_reason ?? "-"}`
      : `ยกเลิกเมื่อ ${stamp(slip.reversed_at)} โดย ${slip.reversed_by_name ?? "-"} เหตุผล: ${slip.reversal_reason ?? "-"} ของกลับเข้าคลัง และยอดไม่นับในค่าใช้จ่ายไซต์แล้ว`}</p>}
    {slip.source === "bill" && !slip.reversed_at && <p className="no-print mt-4 text-sm text-muted-foreground">ใบเบิกอัตโนมัติยกเลิกเดี่ยวๆ ไม่ได้ ต้องยกเลิกที่บิล {slip.bill_id
      ? <Link className={textActionClass} prefetch={false} href={`/stock/bills/${slip.bill_id}`}>{slip.bill_number}</Link> : "-"}</p>}
    {bill && slip.reversed_at && <div className="no-print mt-4 grid justify-items-start gap-3 rounded-sm bg-success-tint p-4 text-success-ink">
      <p className="m-0">{next.length > 0 ? `ยังเหลืออีก ${next.length} ใบเบิกที่ต้องยกเลิก ก่อนยกเลิกบิล ${bill.number}` : `ของกลับเข้าคลังแล้ว ตอนนี้ยกเลิกบิล ${bill.number} ได้`}</p>
      {next.length > 0 ? <Link className={primaryActionClass} prefetch={false} href={slipHref(bill.id, next)}>ไปใบเบิกถัดไป</Link>
        : <Link className={primaryActionClass} prefetch={false} href={`/stock/bills/${bill.id}?cancel=1`}>กลับไปยกเลิกบิล</Link>}</div>}
    {bill && slip.can_reverse && <p className={`${noticeClass} no-print mt-4`}>มาจากบิล {bill.number} ยกเลิกใบเบิกนี้แล้วจะพา{next.length > 0 ? "ไปใบเบิกถัดไป" : "กลับไปยกเลิกบิลต่อ"}</p>}
    <Panel className="mt-6">
      <p className="m-0 text-sm text-muted-foreground">{plots.length > 0 ? `${plots.map(plotLabel).join(", ")} · ` : ""}{stamp(slip.created_at)} · {slip.created_by_name ?? "-"}</p>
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
    {slip.can_reverse && <Panel className="no-print mt-4 grid gap-3"><h2 className="m-0">บันทึกผิด</h2>
      <p className="m-0 text-sm">ใบเบิกแก้ไม่ได้ ถ้าคีย์ผิดให้ยกเลิกรายการนี้ แล้วเบิกใหม่ให้ถูก</p>
      <div><ReverseForm id={slip.id} subject={`ใบเบิก ${slip.number}`} action={reverseIssue} effects={[
        ...items.map(item => `${item} จะกลับเข้าคลัง`), `${total ? `ยอด ${total}` : "ต้นทุน"} จะไม่นับในค่าใช้จ่ายไซต์`, "ใบเบิกยังเปิดดูย้อนหลังได้"]} /></div></Panel>}
  </AppShell>;
}
