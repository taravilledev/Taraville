import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { z } from "zod";
import { primaryActionClass, textActionClass } from "@/components/action-link-styles";
import { Status } from "@/components/status";
import { stockAccess } from "@/lib/stock/access";
import { stockBill, type Bill } from "@/lib/stock/bills";
import { billStateLabel, signedMoney, vatModeLabel } from "@/lib/stock/bill-labels";
import { formatThaiDate } from "@/lib/stock/opening-input";
import { centsByPlace, formatUnitPrice, placeLabel, plotLabel } from "@/lib/stock/unit-price";
import type { requireStockStaff } from "@/lib/supabase/staff";
import { CancelledFacts, Facts, Section } from "../../../costs/payment-section";
import { projectName } from "../../../costs/project-name";
import { EvidenceFiles } from "../../evidence-files";
import { ReverseForm } from "../../reverse-form";
import { attachBillFile, detachBillFile, reverseBill } from "../actions";
import { canUseBills } from "../setup";

const stamp = (value: string) => new Intl.DateTimeFormat("th-TH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Bangkok" }).format(new Date(value));
const qty = (line: { quantity: string | null; qty_decimals: number | null; unit_label: string | null }) =>
  line.quantity === null ? "" : `${line.qty_decimals === null ? Number(line.quantity) : Number(line.quantity).toFixed(line.qty_decimals)} ${line.unit_label ?? ""}`.trim();

/** `null` when the id is not a bill or the reader may not open bills. */
export async function readBill(supabase: Awaited<ReturnType<typeof requireStockStaff>>["supabase"], id: string) {
  return z.uuid().safeParse(id).success && canUseBills(await stockAccess(supabase)) ? stockBill(supabase, id) : null;
}
export const billStatus = (bill: Bill) => <Status tone={bill.state === "draft" ? "waiting" : bill.state === "confirmed" ? "success" : "inactive"}>{billStateLabel[bill.state]}</Status>;
export const billHeading = (bill: Bill) => <>{bill.number ?? "(ร่าง)"} {billStatus(bill)}</>;

export function BillPhotos({ bill }: { bill: Bill }) {
  return <EvidenceFiles title="รูปบิล" page={`/stock/bills/${bill.id}`} ownerId={bill.id} folder="bill" isReasonRequired={bill.state === "confirmed"}
    files={bill.files} canAttach={bill.can_attach} canDetach={bill.can_detach} attachFile={attachBillFile} detachFile={detachBillFile} />;
}

/** Everything about one confirmed or cancelled bill, in the same frame as a payment. The dialog also repeats the total, which the full page has in its header. */
export function BillDetail({ bill, isDialog, isCancelling }: { bill: Bill; isDialog?: boolean; isCancelling?: boolean }) {
  const projects = new Map(bill.lines.flatMap(line => line.project_id && line.project_code ? [[line.project_id, projectName({ code: line.project_code, site_name: line.project_name })]] : []));
  const slips = bill.effects?.slips ?? [];
  // From the lines, not from the cost ledger: a cancelled bill's costs add up to zero there.
  const places = centsByPlace(bill.lines.map(line => ({ kind: line.kind, projectId: line.project_id, isExcluded: line.posting === "excluded_pre_cutover",
    cents: (BigInt(line.pre_vat_cents ?? "0") + BigInt(line.vat_cents ?? "0")).toString() })));
  const projectCents = places.filter(item => projects.has(item.place)).reduce((sum, item) => sum + BigInt(item.cents), BigInt(0));
  const stored = bill.lines.filter(line => line.kind === "material" && !line.project_id && line.posting !== "excluded_pre_cutover").map(line => `${line.product_name} ${qty(line)}`);
  const total = bill.totals && signedMoney(bill.totals.total_cents);

  return <>
    <div className="grid min-w-0 gap-5 md:gap-x-10 md:max-[1099px]:grid-cols-2 min-[1100px]:grid-cols-[minmax(0,19fr)_minmax(0,24fr)_minmax(0,18fr)]">
      <div className="grid min-w-0 content-start gap-5 max-[1099px]:[&>section:last-child]:border-b">
        <Section title="บิลจากร้าน"><Facts facts={[
          ["ผู้ขาย", bill.supplier_name ?? "-"], ["เลขที่บิล", bill.supplier_bill_no ?? "-"], ["วันที่บิล", bill.bill_date && formatThaiDate(bill.bill_date)],
          ["VAT ในบิล", bill.vat_mode && vatModeLabel[bill.vat_mode]], ["ยืนยันโดย", bill.confirmed_by_name ?? "-"], ["ยืนยันเมื่อ", bill.confirmed_at && stamp(bill.confirmed_at)],
          ["เลขบิลซ้ำ", bill.duplicate_acknowledged && "ตรวจแล้ว ไม่ใช่บิลเดียวกัน"], ["เหตุผลที่ลงบิลย้อนหลัง", bill.late_post_reason]]} /></Section>
        <Section title="ของและเงินไปที่ไหน">
          <Facts isMoney facts={places.map(item => [projects.get(item.place) ?? placeLabel[item.place], signedMoney(item.cents)])} />
          <p className="m-0 text-xs text-foreground/75">ยอดรวม VAT แล้ว{slips.length > 0 && <> ใบเบิกอัตโนมัติ {slips.map((slip, index) => <span key={slip.id}>{index > 0 && ", "}<Link prefetch={false} href={`/stock/slips/${slip.id}`}>{slip.number}</Link></span>)}</>}</p>
        </Section>
        {bill.reversed_at ? <CancelledFacts at={stamp(bill.reversed_at)} by={bill.reversed_by_name} reason={bill.reversal_reason}>
          <div className="grid justify-items-start gap-3 text-sm"><p className="m-0">ยอดนี้ไม่นับในค่าใช้จ่าย และของถูกดึงออกจากคลังแล้ว ถ้าซื้อของมาจริง ให้บันทึกบิลใหม่ให้ถูกแล้วยืนยัน ใบเบิกจากคลังที่ยกเลิกไปก่อนหน้านี้ต้องเบิกใหม่เองหลังยืนยันบิล</p>
            <Link className={primaryActionClass} href="/stock/bills/new" prefetch={false}>บันทึกบิลใหม่</Link></div></CancelledFacts>
          : <Section title="บันทึกผิด"><div className="grid gap-3"><p className="m-0 text-sm">บิลที่ยืนยันแล้วแก้ไม่ได้ ถ้าคีย์ผิดให้{bill.can_reverse ? "ยกเลิกรายการนี้" : "ผู้บริหารยกเลิกบิล"} แล้วบันทึกใหม่ให้ถูก</p>
            {bill.can_reverse && <div><ReverseForm id={bill.id} subject={`บิล ${bill.number}${total ? ` ยอด ${total}` : ""}`} action={reverseBill} isOpenAtFirst={isCancelling} effects={[
              ...(projectCents !== BigInt(0) ? [`ยอด ${signedMoney(projectCents.toString())} จะไม่นับในค่าใช้จ่ายไซต์`] : []),
              ...stored.map(item => `${item} จะถูกดึงออกจากคลัง`), ...slips.map(slip => `ใบเบิก ${slip.number} จะถูกยกเลิกไปด้วย`), "บิลยังเปิดดูย้อนหลังได้"]} /></div>}</div></Section>}
      </div>
      <div className="grid min-w-0 content-start gap-5 max-md:[&>section:last-child]:border-b min-[1100px]:-ml-5 min-[1100px]:border-l min-[1100px]:pl-5">
        <Section title="รายการสินค้า"><table className="w-full border-collapse text-sm [&_td]:border-t [&_td]:py-2 [&_td]:pr-3 [&_td]:align-top [&_td:last-child]:pr-0 [&_td:last-child]:text-end [&_td:last-child]:tabular-nums [&_th]:pb-2 [&_th]:text-start [&_th]:text-xs [&_th]:font-normal [&_th]:text-foreground/75 [&_th:last-child]:text-end">
          <thead><tr><th>รายการ</th><th>ของไปที่ไหน</th><th>จำนวนเงิน</th></tr></thead>
          <tbody>{bill.lines.map(line => <tr key={line.id}>
            <td className="[overflow-wrap:anywhere]"><span className="font-medium">{line.product_name ?? line.expense_category_label ?? "ส่วนลด"}</span>
              {line.quantity !== null && <span className="block text-xs text-foreground/75 tabular-nums">{qty(line)}{line.unit_price_centi && ` × ${formatUnitPrice(line.unit_price_centi)}`}</span>}
              {line.exclusion_override_reason && <span className="block text-xs text-foreground/75">นับเข้าคลัง: {line.exclusion_override_reason}</span>}</td>
            <td>{line.project_name ?? line.project_code ?? (line.kind === "material" ? "เข้าคลัง" : "คลัง")}{line.plot_name && <span className="block text-xs text-foreground/75">{plotLabel(line.plot_name)}</span>}
              {line.posting === "excluded_pre_cutover" && <span className="block text-xs text-foreground/75">นับในยอดยกมาแล้ว</span>}</td>
            <td>{line.line_cents ? signedMoney(line.line_cents) : "-"}</td>
          </tr>)}</tbody>
        </table></Section>
        {bill.totals && <Section title="ยอดเงิน"><Facts isMoney facts={[["ก่อน VAT", signedMoney(bill.totals.pre_vat_cents)], ["VAT", bill.vat_mode === "none" ? "ไม่มี" : signedMoney(bill.totals.invoice_vat_cents)], ["ยอดตามบิล", total]]} /></Section>}
      </div>
      <div className="min-w-0 md:-ml-5 md:border-l md:pl-5 md:max-[1099px]:col-start-2 md:max-[1099px]:row-span-2 md:max-[1099px]:row-start-1"><BillPhotos bill={bill} /></div>
    </div>
    {isDialog && <div className="sticky bottom-0 z-10 mt-auto -mx-5 -mb-5 flex flex-wrap items-center justify-between gap-3 border-t bg-card px-5 py-3">
      <p className="m-0"><span className="block text-xs text-foreground/75">ยอดตามบิล</span><strong className="text-lg/[1.3] tabular-nums">{total ?? "-"}</strong></p>
      <Link className={`${textActionClass} gap-2`} href={`/stock/bills/${bill.id}`} prefetch={false}><ExternalLink className="size-4" aria-hidden="true" />เปิดหน้าบิลเต็ม</Link>
    </div>}
  </>;
}
