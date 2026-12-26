import type { ReactNode } from "react";
import Link from "next/link";
import { BILL_GROUPS, billGroup, dueText, owed, paidPart, reportDay, type BillGroup, type OpenBill, type PaidReceipt } from "@/lib/reports/model";
import { paymentMethods } from "@/lib/sales/financial-models";
import { brandLabels } from "@/lib/sales/models";
import { cn } from "@/lib/utils";
import { displayAmount } from "../../summary/summary-model";

// One table for both widths: below md a row becomes a block of two columns, the customer and the amount first.
const table = "w-full border-separate border-spacing-0 text-sm max-md:block max-md:[&_:is(tbody,td)]:block " +
  "[&_thead_th]:border-y [&_thead_th]:bg-secondary [&_thead_th]:px-3 [&_thead_th]:py-2.5 [&_thead_th]:text-start [&_thead_th]:text-xs [&_thead_th]:font-semibold [&_thead_th]:text-muted-foreground " +
  "max-md:[&_thead]:absolute max-md:[&_thead]:size-px max-md:[&_thead]:overflow-hidden max-md:[&_thead]:[clip-path:inset(50%)] " +
  "[&_:is(th,td):first-child]:ps-5 [&_:is(th,td):last-child]:pe-5";
const row = "[&>td]:border-b [&>td]:px-3 [&>td]:py-2.5 [&>td]:align-middle max-md:grid max-md:grid-cols-[minmax(0,1fr)_auto] max-md:gap-x-3 max-md:gap-y-0.5 max-md:border-b max-md:px-3.5 max-md:py-3 max-md:[&>td]:border-0 max-md:[&>td]:p-0!";
const wide = "max-md:col-span-2 max-md:flex! max-md:justify-between max-md:gap-3";
const link = "font-semibold text-primary no-underline hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";
const small = "block text-xs text-muted-foreground";
const money = "text-end tabular-nums whitespace-nowrap";
const phone = "md:hidden";

function Customer({ paper }: { paper: OpenBill | PaidReceipt }) {
  return <td className="max-md:order-1"><Link className={link} href={`/sales/${paper.case_id}`} prefetch={false}>{paper.customer || paper.code}</Link>
    <span className={small}>{paper.code} {brandLabels[paper.brand]}</span></td>;
}

function Paper({ paper, children }: { paper: OpenBill | PaidReceipt; children?: ReactNode }) {
  return <td className="max-md:order-5 max-md:col-span-2">
    <span className={cn(small, phone)}>{paper.label}</span>{children}
    <Link className={cn(link, "max-md:inline-flex max-md:min-h-(--tap-min) max-md:items-center max-md:gap-1")} href={`/sales/documents/${paper.document_id}`} prefetch={false}><span className={phone}>เปิดใบ</span>{paper.number}</Link>
    <span className={cn(small, "max-md:hidden")}>{paper.label}</span></td>;
}

export function BillTable({ bills, today }: { bills: OpenBill[]; today: string }) {
  const groups = (Object.keys(BILL_GROUPS) as BillGroup[]).map(key => ({ key, bills: bills.filter(bill => billGroup(bill, today) === key) })).filter(group => group.bills.length);
  return <table className={table} aria-label="ใบแจ้งชำระที่ยังไม่ได้รับเงิน">
    <thead><tr><th>ครบกำหนด</th><th>ลูกค้า</th><th>ใบแจ้งชำระ</th><th>ออกใบเมื่อ</th><th className="text-end!">ยอดในใบ</th><th className="text-end!">ยังไม่ได้รับ</th></tr></thead>
    {groups.map(group => {
      const isLate = group.key === "late";
      return <tbody key={group.key}>
        <tr className="max-md:flex max-md:items-baseline max-md:justify-between max-md:border-b max-md:bg-secondary max-md:px-3.5 max-md:py-2.5 [&>*]:border-b [&>*]:py-3 max-md:[&>*]:border-0 max-md:[&>*]:p-0!">
          <th scope="rowgroup" colSpan={5} className={cn("px-3 text-start font-semibold", isLate && "text-danger-ink")}>{BILL_GROUPS[group.key]} <span className="ms-1 font-normal text-muted-foreground">{group.bills.length.toLocaleString("th-TH")} ใบ</span></th>
          <td className={cn("px-3 font-semibold", money, isLate && "text-danger-ink")}>{displayAmount(owed(group.bills))}</td>
        </tr>
        {group.bills.map(bill => <tr key={bill.document_id} className={row}>
          <td className={cn("whitespace-nowrap max-md:order-3", wide)}><span><span className={phone}>ครบ </span>{reportDay(bill.due_date)}</span><span className={cn("block text-xs text-muted-foreground max-md:text-sm", isLate && "text-danger-ink!")}>{dueText(bill, today)}</span></td>
          <Customer paper={bill} />
          <Paper paper={bill} />
          <td className="whitespace-nowrap max-md:hidden!">{reportDay(bill.issued_on)}</td>
          <td className={cn(money, "max-md:order-4 max-md:text-muted-foreground", wide, paidPart(bill) === "0" && "max-md:hidden!")}>
            <span><span className={phone}>ยอดในใบ </span>{displayAmount(bill.billed_cents)}</span>{paidPart(bill) !== "0" && <span className="block text-xs text-success-ink max-md:text-sm">รับแล้ว {displayAmount(paidPart(bill))}</span>}</td>
          <td className={cn(money, "font-semibold max-md:order-2")}>{displayAmount(bill.outstanding_cents)}
            {bill.waiting_cents !== "0" && <span className="block text-xs font-medium text-warn-ink">จ่ายแล้ว {displayAmount(bill.waiting_cents)} รอยืนยัน</span>}</td>
        </tr>)}
      </tbody>;
    })}
  </table>;
}

const NO_BILL = "ไม่มีใบแจ้งชำระ";

export function ReceiptTable({ receipts }: { receipts: PaidReceipt[] }) {
  return <table className={table} aria-label="ใบเสร็จที่ออกแล้ว">
    <thead><tr><th>วันที่รับเงิน</th><th>ลูกค้า</th><th>ใบเสร็จ</th><th>จ่ายตามใบแจ้งชำระ</th><th>จ่ายด้วย</th><th className="text-end!">จำนวนเงิน</th></tr></thead>
    <tbody>{receipts.map(receipt => <tr key={receipt.document_id} className={row}>
      <td className="whitespace-nowrap max-md:order-3"><span className={phone}>รับ </span>{reportDay(receipt.paid_date)}</td>
      <Customer paper={receipt} />
      <Paper paper={receipt}><span className={cn(small, phone)}>{receipt.bills.length ? `ใบแจ้งชำระ ${receipt.bills.join(", ")}` : NO_BILL}</span></Paper>
      <td className="max-md:hidden!">{receipt.bills.length ? receipt.bills.map(number => <span key={number} className="block">{number}</span>) : <span className="text-muted-foreground">{NO_BILL}</span>}</td>
      <td className="max-md:order-4 max-md:text-end">{paymentMethods[receipt.method]}</td>
      <td className={cn(money, "font-semibold max-md:order-2")}>{displayAmount(receipt.amount_cents)}</td>
    </tr>)}</tbody>
  </table>;
}
