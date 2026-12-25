import type { AgreementDetail } from "./agreement-models";

type Instalment = AgreementDetail["instalments"][number];
export type ClearsFirst = "house" | "charges";
export type TransferRow = { label: string; isCharge: boolean; gross: string; credit: string; outstanding: string };
export const clearsFirstLabels: Record<ClearsFirst, string> = { house: "ค่าบ้านก่อน", charges: "ค่าใช้จ่ายวันโอนก่อน" };

/** The default receipt description, already said by the rows on the paper. */
export const transferDayLabel = "ยอดชำระวันโอน";

const zero = BigInt(0);
const sum = (rows: TransferRow[], key: "gross" | "credit" | "outstanding") => rows.reduce((total, row) => total + BigInt(row[key]), zero);
/** The balance and the transfer charges: what the customer pays on the transfer day (ADR 0091). */
export const isTransferRow = (row: Pick<Instalment, "label" | "charge_kind">) => row.charge_kind === "transfer" || row.label === "ยอดคงเหลือ";

/** What is still owed on the transfer day, and the invoice that covers it. */
export function transferDay(instalments: Instalment[]) {
  const active = instalments.filter(row => row.is_active && isTransferRow(row)).sort((a, b) => a.position - b.position)
    .map(row => ({ source: row, label: row.label, isCharge: row.charge_kind === "transfer", gross: row.gross_cents, credit: row.credit_cents,
      outstanding: row.balance?.outstanding_cents ?? row.net_cents }));
  const rows = active.filter(row => row.outstanding !== "0");
  const gross = sum(rows, "gross"), credit = sum(rows, "credit"), outstanding = sum(rows, "outstanding");
  const invoiced = rows.find(row => row.source.invoice_document_id)?.source;
  return { rows: rows.map(({ source: _source, ...row }) => { void _source; return row; }) as TransferRow[], gross: gross.toString(), credit: credit.toString(),
    received: (gross - credit - outstanding).toString(), outstanding: outstanding.toString(), documentId: invoiced?.invoice_document_id ?? null };
}

/** How the server spreads one transfer-day amount: every row of the side cleared first, then the other, each in its own order. */
export function spreadTransfer(rows: TransferRow[], amount: string, first: ClearsFirst) {
  let left = BigInt(amount);
  const owed = { house: zero, charges: zero };
  const lines: { label: string; amount_cents: string }[] = [];
  const order = (label: string) => rows.findIndex(row => row.label === label);
  const isFirst = (row: TransferRow) => row.isCharge === (first === "charges");
  for (const row of [...rows.filter(isFirst), ...rows.filter(row => !isFirst(row))]) {
    const owes = BigInt(row.outstanding), part = left < owes ? left : owes;
    if (part > zero) lines.push({ label: row.label, amount_cents: part.toString() });
    left -= part; owed[row.isCharge ? "charges" : "house"] += owes - part;
  }
  lines.sort((a, b) => order(a.label) - order(b.label)); // the paper lists rows in contract order, as the server does
  const isShort = owed.house + owed.charges > zero;
  return { lines, over: left.toString(), house: owed.house.toString(), charges: owed.charges.toString(),
    needsChoice: isShort && new Set(rows.map(row => row.isCharge)).size === 2 };
}

/** The rows of a transfer-day receipt once its amount is corrected. The server takes the old amount off every row and spreads the new one the same way.
 * Null when the new amount does not fit, or when the receipt does not tell which side was cleared first and it matters. */
export function respreadTransfer(instalments: Instalment[], lines: { label: string; amount_cents: string }[], was: string, now: string) {
  const covered = new Map(lines.map(line => [line.label, BigInt(line.amount_cents)]));
  const { rows } = transferDay(instalments.map(row => row.balance && isTransferRow(row)
    ? { ...row, balance: { ...row.balance, outstanding_cents: (BigInt(row.balance.outstanding_cents) + (covered.get(row.label) ?? zero)).toString() } } : row));
  const same = (a: typeof lines, b: typeof lines) => a.length === b.length && a.every((line, i) => line.label === b[i].label && line.amount_cents === b[i].amount_cents);
  const [first, other] = (["house", "charges"] as const).filter(side => same(spreadTransfer(rows, was, side).lines, lines)).map(side => spreadTransfer(rows, now, side));
  return first && first.over === "0" && (!other || same(first.lines, other.lines)) ? first.lines : null;
}
