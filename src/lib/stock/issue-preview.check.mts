import assert from "node:assert/strict";
// @ts-expect-error node runs this file directly and needs the .ts extension
import { estimateCents, previewIssue } from "./issue-preview.ts";

const lot = (id: string, open: string, unitCostCents?: string) => ({ id, doc: id, fifoAt: "2026-11-01T00:00:00Z", open, unitCostCents });
const lots = [lot("a", "2.000", "1000"), lot("b", "5.000", "2000")];

// FIFO: the first Lot is taken whole, the next one covers the rest.
let result = previewIssue(lots, "4", "");
assert.deepEqual(result.pieces.map((piece: { lot: { id: string }; take: number }) => [piece.lot.id, piece.take]), [["a", 2000], ["b", 2000]]);
assert.equal(result.short, false);
assert.equal(estimateCents(result.pieces), 2 * 1000 + 2 * 2000);

// Short: more than all open Lots hold.
result = previewIssue(lots, "7.001", "");
assert.equal(result.short, true);
assert.equal(result.available, 7000);

// A manual Lot takes from itself only, even when the other Lot could cover the rest.
result = previewIssue(lots, "3", "a");
assert.equal(result.short, true);
assert.deepEqual(result.pieces.map((piece: { lot: { id: string } }) => piece.lot.id), ["a"]);
result = previewIssue(lots, "3", "b");
assert.equal(result.short, false);

// Thousandths do not drift: 0.1 + 0.2 of a 0.3 Lot is exactly enough.
assert.equal(previewIssue([lot("c", "0.300")], "0.3", "").short, false);
// Nothing typed yet, or a bad number: no pieces, not short.
assert.deepEqual(previewIssue(lots, "", "").pieces, []);
assert.equal(previewIssue(lots, "abc", "").short, false);
// No unit cost known (no stock.cost_view): no estimate.
assert.equal(estimateCents(previewIssue([lot("d", "1")], "1", "").pieces), null);
console.log("PASS: issue preview takes Lots in order, keeps a manual Lot to itself, reports a shortfall, works in thousandths");
