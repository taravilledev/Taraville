import { z } from "zod";
import { projectPayment } from "@/lib/stock/costs";
import { stockAccess } from "@/lib/stock/access";
import { companyLabel, companyText, costGroupLabel, kindText, thaiShortDate } from "@/lib/stock/cost-view";
import { signedMoney } from "@/lib/stock/bill-labels";
import { bangkokToday } from "@/lib/stock/payment-input";
import type { requireStockStaff } from "@/lib/supabase/staff";
import { noticeClass } from "@/components/notice";
import { Panel } from "@/components/panel";
import { ReverseForm } from "../../../stock/reverse-form";
import { EvidenceFiles } from "../../../stock/evidence-files";
import { attachPaymentFile, detachPaymentFile, reversePayment } from "../../actions";
import { projectName } from "../../project-name";
import { SettleForm } from "./settle-form";

type Payment = NonNullable<Awaited<ReturnType<typeof projectPayment>>>;
const stamp = (value: string) => new Intl.DateTimeFormat("th-TH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Bangkok" }).format(new Date(value));
export const recordedText = (payment: Payment) => `บันทึกเมื่อ ${stamp(payment.created_at)} โดย ${payment.created_by_name ?? "-"}`;

/** `null` when the id is not a payment or the reader has no cost view. */
export async function readPayment(supabase: Awaited<ReturnType<typeof requireStockStaff>>["supabase"], id: string) {
  const access = await stockAccess(supabase);
  return access?.view && access.cost_view && z.uuid().safeParse(id).success ? projectPayment(supabase, id) : null;
}

/** Everything about one payment below its name and sum: the full page and the dialog over the list both show it. */
export function PaymentDetail({ payment }: { payment: Payment }) {
  const facts: [string, string | null][] = [
    ["โครงการ", projectName({ code: payment.project_code, site_name: payment.site_name })], ["แปลงที่", payment.plot_name],
    ["บริษัท", companyText(payment.cost_company, payment.cost_kind)], ["ประเภท", kindText(payment.cost_kind)],
    ["ค่าใช้จ่าย", [...new Set([costGroupLabel[payment.cost_group], payment.category_label])].join(", ")], ["รหัส", payment.account_code],
    ["วันที่เบิก", thaiShortDate(payment.claimed_on)], ["วันที่จ่าย", payment.is_paid ? payment.paid_on && thaiShortDate(payment.paid_on) : payment.reversed_at ? null : "รอจ่าย"],
    ["บันทึกว่าจ่ายแล้ว", payment.settled_at && `${stamp(payment.settled_at)} โดย ${payment.settled_by_name ?? "-"}`],
    ["รายละเอียด", payment.detail], ["มีบิลภาษี", payment.tax_bill_company ? companyLabel[payment.tax_bill_company] : "ไม่มี"],
    ...(payment.withheld_cents === "0" ? [] : [["ภาษีที่หักไว้", signedMoney(payment.withheld_cents)], ["ต้นทุนรวมภาษี", signedMoney(payment.gross_cents)]] satisfies [string, string][]),
  ];
  return <>
    {payment.reversed_at && <p className={`${noticeClass} mt-4`}>กลับรายการแล้วเมื่อ {stamp(payment.reversed_at)} โดย {payment.reversed_by_name ?? "-"} เหตุผล: {payment.reverse_reason} ยอดนี้ไม่ถูกนับในค่าใช้จ่ายแล้ว</p>}
    {payment.can_settle ? <SettleForm id={payment.id} today={bangkokToday()} canAttach={payment.can_attach} />
      : !payment.is_paid && !payment.reversed_at && <p className={`${noticeClass} mt-4`}>รายการนี้ยังไม่ได้จ่าย ผู้ที่บันทึกค่าใช้จ่ายได้เป็นคนใส่วันที่จ่าย</p>}
    <Panel className="mt-4"><dl className="m-0 grid grid-cols-2 gap-x-6 gap-y-3 text-sm max-[480px]:grid-cols-1 [&_dd]:m-0 [&_dd]:font-medium [&_dd]:[overflow-wrap:anywhere] [&_dt]:text-xs [&_dt]:text-foreground/75">
      {facts.filter(([, value]) => value).map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}
    </dl></Panel>
    <EvidenceFiles title="รูปบิลหรือสลิป" page={`/costs/payments/${payment.id}`} ownerId={payment.id} folder="payment" isReasonRequired files={payment.files}
      canAttach={payment.can_attach} canDetach={payment.can_detach} attachFile={attachPaymentFile} detachFile={detachPaymentFile} />
    <div className="mt-4">{payment.can_reverse ? <ReverseForm id={payment.id} title="กลับรายการจ่ายนี้" action={reversePayment}>
      <p className="m-0">ยอดนี้จะถูกหักออกจากค่าใช้จ่ายของโครงการ แล้วบันทึกใหม่ให้ถูกได้ รายการเดิมยังเปิดดูได้</p>
    </ReverseForm> : !payment.reversed_at && <p className="m-0 text-sm text-muted-foreground">รายการที่บันทึกแล้วแก้ไม่ได้ ถ้าคีย์ผิดให้ผู้บริหารกลับรายการ แล้วบันทึกใหม่</p>}</div>
  </>;
}
