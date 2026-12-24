import { z } from "zod";
import { projectPayment } from "@/lib/stock/costs";
import { stockAccess } from "@/lib/stock/access";
import { companyLabel, companyText, costGroupLabel, kindText, thaiShortDate } from "@/lib/stock/cost-view";
import { signedMoney } from "@/lib/stock/bill-labels";
import { bangkokToday } from "@/lib/stock/payment-input";
import type { requireStockStaff } from "@/lib/supabase/staff";
import { Status } from "@/components/status";
import { ReverseForm } from "../../../stock/reverse-form";
import { EvidenceFiles } from "../../../stock/evidence-files";
import { attachPaymentFile, detachPaymentFile, reversePayment } from "../../actions";
import { projectName } from "../../project-name";
import { CancelledFacts, Facts, Section } from "../../payment-section";
import { SettleForm } from "./settle-form";

type Payment = NonNullable<Awaited<ReturnType<typeof projectPayment>>>;
const stamp = (value: string) => new Intl.DateTimeFormat("th-TH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Bangkok" }).format(new Date(value));
export const recordedText = (payment: Payment) => `บันทึกเมื่อ ${stamp(payment.created_at)} โดย ${payment.created_by_name ?? "-"}`;

/** `null` when the id is not a payment or the reader has no cost view. */
export async function readPayment(supabase: Awaited<ReturnType<typeof requireStockStaff>>["supabase"], id: string) {
  const access = await stockAccess(supabase);
  return access?.view && access.cost_view && z.uuid().safeParse(id).success ? projectPayment(supabase, id) : null;
}

/** Everything about one payment, in the same sections as the form that recorded it. The dialog also names the payee and the sum, which the full page has in its header. */
export function PaymentDetail({ payment, isDialog }: { payment: Payment; isDialog?: boolean }) {
  const isUnpaid = !payment.is_paid && !payment.reversed_at;
  return <>
    <div className="grid min-w-0 gap-5 md:gap-x-10 md:max-[1099px]:grid-cols-2 min-[1100px]:grid-cols-3">
      <div className="grid min-w-0 content-start gap-5 max-[1099px]:[&>section:last-child]:border-b">
        <Section title="โครงการ"><Facts facts={[
          ["โครงการ", projectName({ code: payment.project_code, site_name: payment.site_name })], ["แปลงที่", payment.plot_name],
          ["บริษัท", companyText(payment.cost_company, payment.cost_kind)], ["ประเภท", kindText(payment.cost_kind)]]} /></Section>
        <Section title="จ่ายค่าอะไร"><Facts facts={[
          ["ค่าใช้จ่าย", [...new Set([costGroupLabel[payment.cost_group], payment.category_label])].join(", ")], ["รหัส", payment.account_code]]} /></Section>
        {payment.reversed_at ? <CancelledFacts at={stamp(payment.reversed_at)} by={payment.reversed_by_name} reason={payment.reverse_reason}><p className="m-0 text-sm">ยอดนี้ไม่นับในค่าใช้จ่ายแล้ว</p></CancelledFacts>
          : <Section title="บันทึกผิด"><div className="grid gap-3">{payment.can_reverse ? <>
          <p className="m-0 text-sm">รายการที่บันทึกแล้วแก้ไม่ได้ ถ้าคีย์ผิดให้ยกเลิกรายการนี้ แล้วบันทึกใหม่ให้ถูก</p>
          <div><ReverseForm id={payment.id} subject={`จ่าย ${payment.payee} ${signedMoney(payment.net_cents)}`} action={reversePayment}
            effects={["ยอดนี้จะไม่นับในค่าใช้จ่ายโครงการ", "รายการยังเปิดดูย้อนหลังได้"]} /></div></> : <p className="m-0 text-sm text-muted-foreground">รายการที่บันทึกแล้วแก้ไม่ได้ ถ้าคีย์ผิดให้ผู้บริหารยกเลิกรายการ แล้วบันทึกใหม่</p>}</div></Section>}
      </div>
      <div className="grid min-w-0 content-start gap-5 max-md:[&>section:last-child]:border-b min-[1100px]:-ml-5 min-[1100px]:border-l min-[1100px]:pl-5">
        <Section title={<span className="flex flex-wrap items-center gap-2">จ่ายให้ใคร เมื่อไหร่{isUnpaid && <Status tone="waiting">รอจ่าย</Status>}</span>}>
          <Facts facts={[["จ่าย", payment.payee], ["รายละเอียด", payment.detail], ["วันที่เบิก", thaiShortDate(payment.claimed_on)], ["วันที่จ่าย", payment.is_paid ? payment.paid_on && thaiShortDate(payment.paid_on) : null],
            ["บันทึกว่าจ่ายแล้ว", payment.settled_at && `${stamp(payment.settled_at)} โดย ${payment.settled_by_name ?? "-"}`]]} />
          {payment.can_settle ? <SettleForm id={payment.id} today={bangkokToday()} canAttach={payment.can_attach} />
            : isUnpaid && <p className="m-0 text-sm">ผู้ที่บันทึกค่าใช้จ่ายได้เป็นคนใส่วันที่จ่าย</p>}
          {isDialog && <p className="m-0 text-xs text-foreground/75">{recordedText(payment)}</p>}
        </Section>
        <Section title="ยอดเงิน"><Facts isMoney facts={[
          ["ยอดเงินก่อน VAT", signedMoney((BigInt(payment.gross_cents) - BigInt(payment.vat_cents)).toString())],
          ["VAT", payment.vat_cents === "0" ? "ไม่มี" : signedMoney(payment.vat_cents)],
          ["ยอดก่อนหัก", payment.withheld_cents === "0" ? null : signedMoney(payment.gross_cents)],
          ["หักภาษี ณ ที่จ่าย", payment.withheld_cents === "0" ? "ไม่ได้หัก" : signedMoney(payment.withheld_cents)],
          ["มีบิลภาษี ออกในชื่อ", payment.tax_bill_company ? companyLabel[payment.tax_bill_company] : "ไม่มี"]]} /></Section>
      </div>
      <div className="min-w-0 md:-ml-5 md:border-l md:pl-5 md:max-[1099px]:col-start-2 md:max-[1099px]:row-span-2 md:max-[1099px]:row-start-1">
        <EvidenceFiles title="รูปบิลหรือสลิป" page={`/costs/payments/${payment.id}`} ownerId={payment.id} folder="payment" isReasonRequired files={payment.files}
          canAttach={payment.can_attach} canDetach={payment.can_detach} attachFile={attachPaymentFile} detachFile={detachPaymentFile} />
      </div>
    </div>
    {isDialog && <div className="sticky bottom-0 z-10 mt-auto -mx-5 -mb-5 border-t bg-card px-5 py-3">
      <p className="m-0"><span className="block text-xs text-foreground/75">{payment.is_paid ? "จ่ายจริง" : "ยอดที่ต้องจ่าย"}</span><strong className="text-lg/[1.3] tabular-nums">{signedMoney(payment.net_cents)}</strong></p>
    </div>}
  </>;
}
