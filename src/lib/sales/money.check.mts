import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const exports: Record<string, unknown> = {};
runInNewContext(ts.transpileModule(readFileSync(new URL("./money.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText, { exports }, { timeout: 1000 });
const { parseMoney, formatMoney, netSalePrice, installmentAmounts, downInstalments, moneyInHand, overLoanTax } = exports as typeof import("./money");
assert.equal(parseMoney("3540000.01"), "354000001");
assert.equal(formatMoney("354000001"), "3,540,000.01");
for (const invalid of ["-1", "1.001", "NaN", "1e3", "1,000", "92233720368547758.08"]) assert.throws(() => parseMoney(invalid));
assert.equal(netSalePrice("10000", "0", null), "0");
assert.equal(netSalePrice(null, null, "100"), null);
assert.throws(() => netSalePrice("100", null, "101"));
// Money in hand is received less paid back; money only promised back is still in hand.
assert.equal(moneyInHand([{ amount_cents: "10000", totals: { refunded_cents: "2500", reserved_refund_cents: "1000" } }, { amount_cents: "500", totals: {} }]), "8000");
const schedule = [1000, 1800, 1800, 1800, 1800, 1800];
const rows = installmentAmounts("10000000", schedule, "2500000");
assert.equal(rows.at(-1)?.net, "0");
assert.equal(rows.at(-2)?.net, "1100000");
assert.equal(rows.reduce((sum, row) => sum + BigInt(row.net), BigInt(0)).toString(), "7500000");
for (const credit of ["1800000", "2500000", "10000000"]) {
  const result = installmentAmounts("10000000", schedule, credit);
  assert.equal(result.reduce((sum, row) => sum + BigInt(row.net) + BigInt(row.credit), BigInt(0)).toString(), "10000000");
  assert.ok(result.every(row => BigInt(row.net) >= BigInt(0)));
}
assert.equal(installmentAmounts("2", [2500, 2500, 2500, 2500]).at(-1)?.net, "2");
assert.throws(() => installmentAmounts("100", [5000]));
assert.throws(() => installmentAmounts("100", [10000], "101"));
assert.deepEqual({ ...downInstalments("12000000", 12) }, { each: "1000000", last: "1000000" });
assert.deepEqual({ ...downInstalments("1000", 3) }, { each: "333", last: "334" });
assert.equal(overLoanTax("24000000"), "1032000"); // 240,000.00 -> 10,320.00
assert.equal(overLoanTax("0"), "0");
assert.equal(overLoanTax("11"), "0"); // 0.473 satang
assert.equal(overLoanTax("12"), "1"); // 0.516 satang
assert.throws(() => overLoanTax("-1"));

console.log("PASS: over-loan tax, down instalments, exact satang, promotion zero, credit conservation and zero-net instalments");
