import { useId } from "react";
import Link from "next/link";
import { Notice } from "@/components/notice";
import { buttonVariants } from "@/components/ui/button";
import { taskHref } from "@/lib/sales/tasks";
import { ActionForm } from "@/app/(backoffice)/walkin/action-form";
import { formatMoney } from "@/lib/sales/money";
import { addDownPayment, changeDownPlan, setTransferAmount } from "../../transfer-actions";
import { issuePointInvoice } from "../../agreement-actions";
import { transferDay, transferDayLabel } from "@/lib/sales/transfer-day";
import { downPlan, earlierUnpaid, houseOutstanding } from "@/lib/sales/down-plan";
import { todayInBangkok } from "@/lib/sales/date";
import { InvoiceOnPaper, ReceiveOnPaper } from "./money-tasks";
import { loadPaperPanels } from "./paper-panels";
import { SettlementPaperForm } from "./settlement-paper-form";
import { suggestedOverLoan } from "@/lib/sales/settlement-draft";
import type { Panel } from "./use-paper-panels";
import { idOf, type TaskData } from "./task-data";
import { customerSnapshotSchema } from "@/lib/sales/models";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

const balanceOf = (agreement: TaskData["agreement"]) => (agreement?.instalments ?? [])
  .filter(row => row.is_active && row.charge_kind === "house").sort((a, b) => b.position - a.position)[0];

/** The rows of a transfer-day paper: they were worked out on the transfer-day summary, not agreed in the contract. */
const transferRowsFrom = ({ sale, tasks }: TaskData): Panel => ({ title: "รายการวันโอน", shut: { why: "มาจากสรุปยอดวันโอน คิดใหม่ได้จนกว่าจะออกใบแจ้งชำระหรือรับเงินวันโอน",
  page: tasks?.some(task => task.name === "transfer-amount") ? { href: taskHref(sale.id, "transfer-amount"), label: "ไปคิดยอดวันโอนใหม่" } : undefined } });

export function AddDownPaymentTask({ sale, agreement }: TaskData) {
  const id = useId();
  const balance = balanceOf(agreement);
  return <ActionForm action={addDownPayment.bind(null, idOf(sale))} label="เพิ่มงวดดาวน์">
    <p>ยอดคงเหลือตอนนี้ {formatMoney(balance?.net_cents ?? "0")} บาท งวดใหม่จะหักจากยอดนี้ ราคาบ้านรวมไม่เปลี่ยน</p>
    <Field><FieldLabel htmlFor={`${id}-amount`}>ยอดงวดดาวน์ (บาท)</FieldLabel><Input id={`${id}-amount`} name="amount" inputMode="decimal" required /></Field>
  </ActionForm>;
}

export function ReceiveDownPaymentTask(data: TaskData) {
  const plan = downPlan(data.agreement?.instalments ?? [], todayInBangkok());
  if (!plan) return null;
  const unpaid = plan.rows.filter(row => row.outstanding > BigInt(0)).map(row => ({ number: row.number, outstanding: row.outstanding.toString() }));
  return <ReceiveOnPaper data={data} items={[{ kind: "instalment", description: "เงินดาวน์", owed: unpaid[0]?.outstanding ?? "0" }]}
    downPlan={{ unpaid, late: plan.late.toString() }} hiddenFields={{ invoice_id: "", is_down: "true" }} />;
}

/** The transfer-day summary counts earlier unpaid money but this amount does not, so staff hear about it before the customer gets two totals. */
function EarlierUnpaidNotice({ sale, agreement, canMergeDown }: TaskData) {
  const earlier = earlierUnpaid(agreement?.instalments ?? []);
  if (earlier.total === BigInt(0)) return null;
  const canMerge = canMergeDown && earlier.down > BigInt(0);
  return <Notice className="mb-4 grid justify-items-start gap-2 tabular-nums">
    <p><strong>ยังมีงวดก่อนหน้าค้าง {formatMoney(earlier.total.toString())} บาท ไม่รวมในยอดด้านล่าง</strong></p>
    <p>{earlier.parts.map(part => `${part.label} ${formatMoney(part.amount.toString())} บาท`).join(" และ ")}</p>
    <p>ใบสรุปยอดวันโอนรวมเงินก้อนนี้ไว้แล้ว ยอดสองใบจึงไม่เท่ากัน{canMerge && " ถ้าจะให้ลูกค้าจ่ายดาวน์ที่ค้างในวันโอน ให้กดลูกค้าพร้อมโอนก่อน หลังออกใบหรือรับเงินวันโอนแล้วจะรวมไม่ได้"}</p>
    <p className="flex flex-wrap gap-3">{canMerge && <Link className={buttonVariants({ variant: "outline", size: "auto" })} href={taskHref(sale.id, "merge-down-payments")} prefetch={false}>ลูกค้าพร้อมโอน</Link>}
      <Link className={buttonVariants({ variant: "outline", size: "auto" })} href={`/sales/${sale.id}?tab=money#schedule`} prefetch={false}>ไปเก็บงวดที่ค้าง</Link></p>
  </Notice>;
}

export function ReceiveTransferDayTask(data: TaskData) {
  const day = transferDay(data.agreement?.instalments ?? []);
  if (!day.rows.length) return null;
  return <><EarlierUnpaidNotice {...data} /><ReceiveOnPaper data={data} deal={transferRowsFrom(data)} items={[{ kind: "instalment", description: transferDayLabel, owed: day.outstanding }]}
    transferRows={day.rows} hiddenFields={{ invoice_id: "", is_transfer: "true" }} /></>;
}

export function IssueTransferInvoiceTask(data: TaskData) {
  const day = transferDay(data.agreement?.instalments ?? []);
  if (!day.rows.length) return null;
  return <><EarlierUnpaidNotice {...data} /><InvoiceOnPaper data={data} deal={transferRowsFrom(data)} action={issuePointInvoice.bind(null, "transfer", idOf(data.sale))}
    label={`ยอดชำระวันโอน ${day.rows.length} รายการ`} grossCents={day.gross} creditCents={day.credit} receivedCents={day.received} amountCents={day.outstanding}
    lines={day.rows.map(row => ({ label: row.label, amount_cents: row.gross }))} /></>;
}

const sumRow = "flex justify-between gap-4 py-2";
export function MergeDownPaymentsTask({ sale, agreement }: TaskData) {
  const plan = downPlan(agreement?.instalments ?? [], todayInBangkok());
  const balance = balanceOf(agreement);
  if (!plan || !balance) return null;
  return <ActionForm action={changeDownPlan.bind(null, "merge", idOf(sale))} label="รวมเข้ายอดวันโอน">
    <p>รวมดาวน์ที่ยังไม่ชำระเข้ายอดวันโอน ลูกค้าจ่ายครั้งเดียวในวันโอน</p>
    <dl className="max-w-xl tabular-nums">
      <div className={sumRow}><dt>ยอดคงเหลือตอนนี้</dt><dd>{formatMoney(balance.net_cents)}</dd></div>
      <div className={sumRow}><dt>ดาวน์ที่ยังไม่ชำระ {plan.unpaidCount} งวด</dt><dd>+ {formatMoney(plan.outstanding.toString())}</dd></div>
      <div className={`${sumRow} border-t text-lg font-bold`}><dt>ยอดคงเหลือใหม่</dt><dd>{formatMoney((BigInt(balance.net_cents) + plan.outstanding).toString())}</dd></div>
    </dl>
    <p className="text-sm text-muted-foreground">ราคาบ้าน เงินที่รับแล้ว และใบเสร็จไม่เปลี่ยน ใบแจ้งชำระดาวน์ที่ยังไม่มีเงินเข้าจะถูกยกเลิก กลับมาผ่อนต่อได้จนกว่าจะออกใบแจ้งชำระวันโอน</p>
  </ActionForm>;
}

export function RestoreDownPaymentsTask({ sale, agreement }: TaskData) {
  const plan = downPlan(agreement?.instalments ?? [], todayInBangkok());
  if (!plan) return null;
  return <ActionForm action={changeDownPlan.bind(null, "restore", idOf(sale))} label="กลับไปผ่อนดาวน์ต่อ">
    <p>ยอด {formatMoney(plan.merged.toString())} บาทจะย้ายจากยอดคงเหลือกลับไปเป็นงวดดาวน์ตามแผนเดิม ราคาบ้านและเงินที่รับแล้วไม่เปลี่ยน</p>
  </ActionForm>;
}

/** The transfer-day summary, typed on its own paper. Saving again takes the last gift difference out of the price before adding the new one. */
export async function TransferAmountTask(data: TaskData) {
  const { sale, agreement, settlement, finance, reservation } = data;
  const { panels, workspace } = await loadPaperPanels(data);
  const balance = balanceOf(agreement), before = BigInt(settlement?.freebies_difference_cents ?? "0");
  const without = (value: string | null | undefined) => (BigInt(value ?? "0") - before).toString();
  const [development, plot] = sale.unit_label?.split(" · ") ?? [];
  const model = workspace.developments.flatMap(item => item.units).find(unit => unit.id === sale.unit_id)?.details.model;
  const mortgage = reservation?.last_summary?.mortgage_cents, price = without(sale.net_price_cents);
  return <SettlementPaperForm action={setTransferAmount.bind(null, idOf(sale))} last={settlement ?? null} customer={customerSnapshotSchema.parse(sale.customer_snapshot ?? {})} date={todayInBangkok()} panels={panels}
    suggestedOverLoan={suggestedOverLoan(typeof mortgage === "string" ? mortgage : null, price)}
    base={{ price, outstanding: without(houseOutstanding(agreement?.instalments ?? []).toString()), deductible: (BigInt(without(balance?.gross_cents)) - BigInt(balance?.credit_cents ?? "0")).toString() }}
    facts={{ development, plot, model: typeof model === "string" ? model : settlement?.model ?? finance?.house_name, contract_number: settlement?.contract_number ?? agreement?.documents.find(doc => doc.id === balance?.contract_id)?.number }} />;
}
