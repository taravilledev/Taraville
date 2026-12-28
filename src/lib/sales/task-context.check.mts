// Run: node src/lib/sales/task-context.check.mts
import assert from "node:assert/strict";
import { loadWith } from "../load-for-check.mjs";

const { taskContext } = loadWith({})("lib/sales/task-context.ts") as typeof import("./task-context");
type Source = Parameters<typeof taskContext>[0];

const source = (due: string | null, requests: [string, string][] = [], payments = 1) => ({
  sale: { brand: "TARAVILLE", status: due === null ? "contracted" : "cancelled", permissions: {} },
  finance: { payments: Array.from({ length: payments }, () => ({})), documents: [], pending: [], design_bills: [], invoices: [], receipts: [] },
  agreement: null, reservation: null, work: [], staffId: "",
  refunds: requests.map(([state, amount_cents], index) => ({ id: String(index), state, amount_cents })),
  closeout: due === null ? null : { refund_due_cents: due },
}) as unknown as Source;
const canAsk = (...args: Parameters<typeof source>) => taskContext(source(...args)).hasRefundable;

// An open sale: any money received can be asked back. Nothing received, nothing to ask.
assert.equal(canAsk(null), true);
assert.equal(canAsk(null, [], 0), false);
// After closing, the signed agreement decides, the same limit the database keeps (refund_exceeds_signed_closeout).
assert.equal(canAsk("0"), false, "closed with no refund");
assert.equal(canAsk("50000"), true, "closed with a refund still to ask for");
assert.equal(canAsk("50000", [["pending", "20000"]]), true, "part of it is still unasked");
assert.equal(canAsk("50000", [["pending", "20000"], ["approved", "30000"]]), false, "all of it is already asked for");
assert.equal(canAsk("50000", [["rejected", "50000"], ["withdrawn", "50000"], ["paid", "50000"]]), true, "ended requests hold nothing; paid ones already lowered what is due");
console.log("PASS: a refund is offered only while money can still be asked back");
