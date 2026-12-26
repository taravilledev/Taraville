const ZERO = BigInt(0);

export type ReportInstalment = {
  outstanding: string | null;
  reference: boolean;
  billed: boolean;
  due: string | null;
};

function currentBalance(row: ReportInstalment) {
  return row.reference || row.outstanding === null ? ZERO : BigInt(row.outstanding);
}

export function isOverdue(row: ReportInstalment, today: string) {
  return row.billed && row.due !== null && row.due < today && currentBalance(row) > ZERO;
}

export function collectionTotals(rows: ReportInstalment[], today: string) {
  return rows.reduce((totals, row) => {
    const balance = currentBalance(row);
    if (row.billed) totals.billed += balance;
    else totals.unbilled += balance;
    if (isOverdue(row, today)) totals.overdue += balance;
    return totals;
  }, { billed: ZERO, unbilled: ZERO, overdue: ZERO });
}

/** Percent of the bar for received, billed and unpaid, and not billed yet. A negative net received takes no room. */
export function collectionShares(received: bigint | null, billed: bigint | null, unbilled: bigint | null) {
  const parts = [received, billed, unbilled].map(amount => amount !== null && amount > ZERO ? amount : ZERO);
  const total = parts.reduce((sum, amount) => sum + amount, ZERO);
  return parts.map(amount => total > ZERO ? Number(amount * BigInt(10000) / total) / 100 : 0);
}
