import type { AgreementDetail } from "./agreement-models";

type Instalment = AgreementDetail["instalments"][number];
export type DownRow = { id: string; number: number; label: string; planDate: string | null; full: bigint; paid: bigint; outstanding: bigint; isMerged: boolean; isLate: boolean };
const zero = BigInt(0);
const isHouse = (row: Instalment) => row.charge_kind === "house";
const owed = (row: Instalment) => !row.is_active ? zero : BigInt(row.balance?.outstanding_cents ?? row.net_cents);

/** What the customer still owes for the house, on any row: the figure that decides the transfer day. */
export const houseOutstanding = (instalments: Instalment[]) => instalments.filter(isHouse).reduce((sum, row) => sum + owed(row), zero);
/** The part of it billed on the transfer day; money still owed from an earlier step, such as the contract day, is not in it. */
export const houseOnTransferDay = (instalments: Instalment[]) => houseOutstanding(instalments.filter(row => row.label === "ยอดคงเหลือ"));

/** House money still owed from before the transfer day: the summary counts it, the transfer-day invoice and receipt do not. */
export function earlierUnpaid(instalments: Instalment[]) {
  const rows = instalments.filter(row => isHouse(row) && row.label !== "ยอดคงเหลือ" && owed(row) > zero).sort((a, b) => a.position - b.position);
  const down = rows.filter(row => row.label.startsWith("เงินดาวน์"));
  return { total: houseOutstanding(rows), down: houseOutstanding(down),
    parts: [...rows.filter(row => !down.includes(row)).map(row => ({ label: row.label, amount: owed(row) })),
      ...(down.length ? [{ label: `เงินดาวน์ ${down.length} งวด`, amount: houseOutstanding(down) }] : [])] };
}

/** ADR 0090: the down payments of a Taraville contract as one plan. Null when the contract has none. */
export function downPlan(instalments: Instalment[], today: string) {
  const rows: DownRow[] = instalments.filter(row => isHouse(row) && row.label.startsWith("เงินดาวน์") && (row.is_active || row.merged_cents))
    .sort((a, b) => a.position - b.position).map((row, index) => {
      const outstanding = owed(row), merged = BigInt(row.merged_cents ?? "0"), gross = BigInt(row.gross_cents);
      return { id: row.id, number: index + 1, label: row.label, planDate: row.plan_date ?? null,
        // A closed row keeps its own amount when nothing was paid, and only the paid part otherwise.
        full: row.is_active ? gross + merged : gross, paid: row.is_active ? gross - outstanding : zero, outstanding,
        isMerged: merged > zero, isLate: outstanding > zero && row.plan_date != null && row.plan_date < today };
    });
  if (rows.length === 0) return null;
  const sum = (pick: (row: DownRow) => bigint) => rows.reduce((total, row) => total + pick(row), zero);
  const late = rows.filter(row => row.isLate);
  return { rows, full: sum(row => row.full), paid: sum(row => row.paid), outstanding: sum(row => row.outstanding),
    merged: rows.reduce((total, row) => total + (row.isMerged ? row.full - row.paid - row.outstanding : zero), zero),
    unpaidCount: rows.filter(row => row.outstanding > zero).length, isClosed: rows.some(row => row.isMerged),
    lateCount: late.length, late: late.reduce((total, row) => total + row.outstanding, zero) };
}

/** What to chase first: the oldest late instalments, what is left of them as one sum, and the next one to come. */
export function downFollowUp(rows: DownRow[], limit = 3) {
  const late = rows.filter(row => row.isLate), more = late.slice(limit);
  return { late: late.slice(0, limit), moreCount: more.length, more: more.reduce((sum, row) => sum + row.outstanding, zero),
    next: rows.find(row => row.outstanding > zero && !row.isLate) ?? null };
}

/** Which instalments an amount covers, oldest first: the same rule the database applies when the money is confirmed. */
export function spreadDown(unpaid: { number: number; outstanding: string }[], amount: string) {
  let left = BigInt(amount);
  const hit: number[] = [];
  let short = zero;
  for (const row of unpaid) {
    if (left === zero) break;
    const owes = BigInt(row.outstanding), part = left < owes ? left : owes;
    hit.push(row.number); left -= part; short = owes - part;
  }
  return { first: hit[0], last: hit[hit.length - 1], short: short.toString(), over: left.toString() };
}
