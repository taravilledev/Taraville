import Link from "next/link";
import type { FinancialDetail } from "@/lib/sales/financial-models";
import { paymentKinds, paymentMethods } from "@/lib/sales/financial-models";
import { formatMoney } from "@/lib/sales/money";
import { formatDate } from "@/lib/sales/date";
import { findTask, taskHref } from "@/lib/sales/tasks";
import type { SummaryData } from "./task-link";
import { MoneyDrawer } from "./money-drawers";
import { buttonVariants } from "@/components/ui/button";
import { WorkActions, WorkCard } from "@/components/work-card";

const outline = buttonVariants({ variant: "outline", size: "auto" });

export function PendingPayments({ data, payments }: { data: SummaryData; payments: FinancialDetail["pending"] }) {
  const { sale, finance } = data;
  if (!finance || !payments.length) return null;
  const can = sale.permissions, isBkp = sale.brand === "BAAN_KUNAPAP";
  return <WorkCard id="pending" className="border-warn-line" title={`เงินเข้ารอยืนยัน (${payments.length})`} note="ยังไม่นับเป็นเงินรับจริงจนกว่าจะตรวจสอบและยืนยัน">
    <ul className="m-0 grid list-none divide-y p-0">{payments.map(payment => {
      const confirm = can["financial.confirm"] && can["receipt.issue"] && finance.issuer_ready && findTask(data.tasks, "confirm-payment", payment.id);
      const withdraw = findTask(data.tasks, "withdraw-payment", payment.id);
      return <li key={payment.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0">
        <div className="min-w-0 text-sm wrap-anywhere text-muted-foreground"><p className="font-semibold text-foreground tabular-nums">{paymentKinds[payment.kind]} {formatMoney(payment.amount_cents)} บาท</p>
          <p>{paymentMethods[payment.method]} · {formatDate(payment.paid_date)} · {payment.payer_name}</p><p>{payment.description}</p>
          {!confirm && <p>รอผู้มีสิทธิ์ตรวจสอบและยืนยันรับเงิน</p>}</div>
        <WorkActions>
          {confirm && (isBkp ? <MoneyDrawer task="confirm-payment" row={payment.id} data={data} variant="default" label="ตรวจใบเสร็จและยืนยันรับเงิน" />
            : <Link className={outline} href={taskHref(sale.id, "confirm-payment", payment.id)} prefetch={false}>ตรวจใบเสร็จและยืนยันรับเงิน</Link>)}
          {payment.proof_path && <Link className={outline} href={`/sales/${sale.id}/evidence?path=${encodeURIComponent(payment.proof_path)}`} target="_blank" rel="noopener noreferrer" prefetch={false}>เปิดหลักฐาน</Link>}
          {withdraw && (isBkp ? <MoneyDrawer task="withdraw-payment" row={payment.id} data={data} label="ถอนรายการที่เตรียมไว้" />
            : <Link className={outline} href={taskHref(sale.id, "withdraw-payment", payment.id)} prefetch={false}>ถอนรายการที่เตรียมไว้</Link>)}
        </WorkActions>
      </li>;
    })}</ul>
  </WorkCard>;
}
