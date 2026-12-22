import type { AgreementDetail } from "./agreement-models";
import type { FinancialDetail } from "./financial-models";
import type { SalesCase } from "./models";
import type { Reservation } from "./reservation-models";
import { findTask, type Task } from "./tasks";
import { isTransferRow, transferDay } from "./transfer-day";

export type PointKey = "booking" | "contract" | "down" | "transfer";
export type OpenInvoice = { id: string; number: string | null; label: string; dueDate: string | null; outstanding: string };
export type CollectionPoint = { key: PointKey; label: string; outstanding: string; total: string; note?: string; invoices: OpenInvoice[];
  receive?: Task; issue?: Task; extra: Task[] };
type Instalment = AgreementDetail["instalments"][number];
type Input = { sale: Pick<SalesCase, "brand" | "status">; agreement: AgreementDetail | null; finance: FinancialDetail | null; reservation?: Reservation | null; tasks: Task[] };

const zero = BigInt(0);
const isDown = (row: Instalment) => row.label.startsWith("เงินดาวน์");
const owed = (row: Instalment) => BigInt(row.balance?.outstanding_cents ?? row.net_cents);
const sum = (rows: Instalment[], value: (row: Instalment) => bigint) => rows.reduce((total, row) => total + value(row), zero).toString();
/** Rows shown by one of the four points; anything else on an amended contract keeps its own line. */
export const isPointRow = (row: Instalment) => row.label === "เงินจอง" || row.label === "วันทำสัญญา" || isDown(row) || isTransferRow(row);

/** Where a Taraville sale collects money (ADR 0091), each with what is owed, its open invoices and what this person may do. */
export function collectionPoints({ sale, agreement, finance, reservation, tasks }: Input): CollectionPoint[] {
  if (sale.brand !== "TARAVILLE" || sale.status === "cancelled" || !agreement || !finance) return [];
  const rows = agreement.instalments.filter(row => row.is_active).sort((a, b) => a.position - b.position);
  const hasContract = rows.length > 0;
  const task = (name: Task["name"], row?: string) => findTask(tasks, name, row);
  const extra = (...names: Task["name"][]) => names.flatMap(name => task(name) ?? []);
  const number = (id: string) => finance.documents.find(doc => doc.id === id)?.number ?? null;
  const invoice = (row: Instalment, label = row.label, outstanding = owed(row).toString()): OpenInvoice[] => row.invoice_document_id && outstanding !== "0"
    ? [{ id: row.invoice_document_id, number: number(row.invoice_document_id), label, dueDate: row.invoice_due_date ?? null, outstanding }] : [];
  const points: CollectionPoint[] = [];

  const bookingRow = rows.find(row => row.label === "เงินจอง"), summary = reservation?.summary;
  if (bookingRow) points.push({ key: "booking", label: "เงินจอง", total: bookingRow.gross_cents, outstanding: owed(bookingRow).toString(), invoices: invoice(bookingRow), extra: [] });
  else if (summary?.booking_cents && summary.booking_cents !== "0") {
    const left = BigInt(summary.booking_cents) - BigInt(reservation!.booking_received_cents), open = reservation!.booking_invoice;
    const canCollect = reservation!.booking_contract_id != null && left > zero;
    points.push({ key: "booking", label: "เงินจอง", total: summary.booking_cents, outstanding: (left > zero ? left : zero).toString(),
      invoices: open && open.outstanding_cents !== "0" ? [{ id: open.document_id, number: open.number, label: "เงินจอง", dueDate: open.due_date, outstanding: open.outstanding_cents }] : [],
      ...(canCollect ? { receive: task("prepare-payment"), issue: task("issue-booking-invoice") } : left > zero ? { note: "เก็บได้หลังทำสัญญาจอง" } : {}), extra: [] });
  }

  const contractRow = rows.find(row => row.label === "วันทำสัญญา");
  if (contractRow) points.push({ key: "contract", label: "เงินวันทำสัญญา", total: contractRow.gross_cents, outstanding: owed(contractRow).toString(),
    invoices: invoice(contractRow), receive: task("prepare-instalment", contractRow.id), issue: task("issue-invoice", contractRow.id), extra: [] });
  else if (!hasContract && summary?.contract_cents && summary.contract_cents !== "0")
    points.push({ key: "contract", label: "เงินวันทำสัญญา", total: summary.contract_cents, outstanding: summary.contract_cents, invoices: [], note: "เก็บได้หลังเซ็นสัญญาจะซื้อจะขาย", extra: [] });

  const downs = rows.filter(isDown), isMerged = agreement.instalments.some(row => row.merged_cents);
  if (downs.length || isMerged) {
    const invoices = downs.flatMap(row => invoice(row));
    // One open invoice per point: the next one is offered once the last is settled.
    const next = invoices.length ? undefined : downs.find(row => owed(row) > zero && task("issue-invoice", row.id));
    points.push({ key: "down", label: "เงินดาวน์", total: sum(downs, row => BigInt(row.gross_cents)), outstanding: sum(downs, owed), invoices,
      receive: task("receive-down-payment"), issue: next && task("issue-invoice", next.id), note: isMerged ? "ส่วนที่ยังไม่ชำระรวมเข้ายอดวันโอนแล้ว" : undefined, extra: [] });
  }

  const transferRows = rows.filter(isTransferRow);
  if (transferRows.length) {
    const day = transferDay(rows), hasSettlement = finance.documents.some(doc => doc.kind === "settlement" && doc.state === "issued");
    // Rows on one paper are one invoice; a paper issued before 20270101100000 may cover the balance only.
    const papers = [...new Set(transferRows.flatMap(row => row.invoice_document_id && owed(row) > zero ? [row.invoice_document_id] : []))];
    points.push({ key: "transfer", label: "ยอดวันโอน", total: sum(transferRows, row => BigInt(row.gross_cents)), outstanding: day.outstanding,
      invoices: papers.flatMap(id => { const covered = transferRows.filter(row => row.invoice_document_id === id); return invoice(covered[0], "ยอดวันโอน", sum(covered, owed)); }),
      receive: task("receive-transfer-day"), issue: task("issue-transfer-invoice"),
      note: !hasSettlement && day.outstanding !== "0" ? "คิดยอดวันโอนก่อน จึงรับเงินหรือออกใบแจ้งชำระได้" : undefined, extra: extra("transfer-amount") });
  }
  return points;
}
