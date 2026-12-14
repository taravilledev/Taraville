/** What the outstanding money on a Taraville case is for, shown under "ค้างชำระ". Amounts are satang strings. */
export type DueNote = { label: string; cents: string; date: string | null };
type Input = {
  status: string;
  summary: { booking_cents: string | null; contract_cents?: string | null; contract_date?: string | null } | null;
  bookingReceived: string;
  instalment: { label: string; outstanding_cents: string; due_date?: string | null } | null;
};

export function dueNote({ status, summary, bookingReceived, instalment }: Input): DueNote | null {
  if (status === "contracted") return instalment && BigInt(instalment.outstanding_cents) > BigInt(0)
    ? { label: instalment.label, cents: instalment.outstanding_cents, date: instalment.due_date ?? null } : null;
  if ((status !== "draft" && status !== "reserved") || !summary) return null;
  const booking = BigInt(summary.booking_cents ?? "0");
  const received = BigInt(bookingReceived);
  if (booking > received) return { label: "เงินจอง", cents: (booking - received).toString(), date: null };
  const contract = BigInt(summary.contract_cents || "0");
  return contract > BigInt(0) ? { label: "เงินวันทำสัญญา", cents: contract.toString(), date: summary.contract_date || null } : null;
}
