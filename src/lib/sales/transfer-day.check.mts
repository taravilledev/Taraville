import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const exports: Record<string, unknown> = {};
runInNewContext(ts.transpileModule(readFileSync(new URL("./transfer-day.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText, { exports }, { timeout: 1000 });
const { spreadTransfer, transferDay } = exports as typeof import("./transfer-day");
type TransferRow = import("./transfer-day").TransferRow;

const same = (actual: unknown, expected: unknown) => assert.equal(JSON.stringify(actual), JSON.stringify(expected)); // arrays from the sandbox are another realm

const rows: TransferRow[] = [
  { label: "ยอดคงเหลือ", isCharge: false, gross: "183000000", credit: "0", outstanding: "183000000" },
  { label: "ค่าโอนกรรมสิทธิ์", isCharge: true, gross: "2000000", credit: "0", outstanding: "2000000" },
  { label: "ค่ามิเตอร์น้ำและไฟฟ้า", isCharge: true, gross: "1500000", credit: "0", outstanding: "1500000" }];
// ADR 0091: 1,830,000 against 1,865,000 leaves 35,000 on the side that was not cleared first.
const house = spreadTransfer(rows, "183000000", "house");
same([house.house, house.charges, house.needsChoice, house.lines.length], ["0", "3500000", true, 1]);
const charges = spreadTransfer(rows, "183000000", "charges");
same([charges.house, charges.charges, charges.lines.map(line => line.amount_cents)], ["3500000", "0", ["179500000", "2000000", "1500000"]]);
assert.equal(spreadTransfer(rows, "186500000", "house").needsChoice, false, "paid in full: nothing to choose");
assert.equal(spreadTransfer(rows.slice(1), "100", "house").needsChoice, false, "only charges are owed");
assert.equal(spreadTransfer(rows, "186500001", "house").over, "1");
const row = (label: string, charge_kind: string, outstanding: string | null, position: number, document: string | null = null) => ({ label, charge_kind, position, is_active: true,
  gross_cents: "100", credit_cents: "0", net_cents: "100", invoice_document_id: document, balance: outstanding == null ? null : { outstanding_cents: outstanding } });
const day = transferDay([row("วันทำสัญญา", "house", null, 1), row("ค่าโอนกรรมสิทธิ์", "transfer", null, 4), row("ยอดคงเหลือ", "house", "40", 3, "doc"), row("ค่ามิเตอร์น้ำและไฟฟ้า", "transfer", "0", 5)] as never);
same([day.rows.map(item => item.label), day.gross, day.received, day.outstanding, day.documentId], [["ยอดคงเหลือ", "ค่าโอนกรรมสิทธิ์"], "200", "60", "140", "doc"]);
console.log("transfer day ok");
