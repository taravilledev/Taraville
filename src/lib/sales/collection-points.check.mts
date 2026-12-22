import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";

function load(file: string, imports: Record<string, unknown> = {}) {
  const exports: Record<string, unknown> = {};
  runInNewContext(ts.transpileModule(readFileSync(new URL(file, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText, { exports, require: (name: string) => imports[name] }, { timeout: 1000 });
  return exports;
}
const findTask = (tasks: { name: string; row?: string }[], name: string, row?: string) => tasks.find(task => task.name === name && task.row === row);
const { collectionPoints } = load("./collection-points.ts", { "./tasks": { findTask }, "./transfer-day": load("./transfer-day.ts") }) as typeof import("./collection-points");
const task = (name: string, row?: string) => ({ name, row, label: name, group: "main" });
const row = (position: number, label: string, net: string, patch: Record<string, unknown> = {}) => ({ id: `r${position}`, position, label, charge_kind: "house", is_active: true,
  gross_cents: net, credit_cents: "0", net_cents: net, balance: null, invoice_document_id: null, ...patch });
const points = (instalments: unknown[], tasks: unknown[], patch: Record<string, unknown> = {}) => collectionPoints({ sale: { brand: "TARAVILLE", status: "contracted" }, agreement: { instalments },
  finance: { documents: [{ id: "paper", number: "TRV-I69-0001", kind: "invoice", state: "issued" }] }, tasks, ...patch } as never);
const brief = (list: ReturnType<typeof points>) => list.map(point => `${point.key}:${point.outstanding}/${point.total}:${point.invoices.length}:${point.receive?.name ?? "-"}:${point.issue?.row ?? point.issue?.name ?? "-"}`).join(" ");

// Before the contract: booking is collected once its reservation contract exists; contract day only shows what is coming.
const reservation = { summary: { booking_cents: "1000", contract_cents: "6000" }, booking_contract_id: null, booking_received_cents: "400", booking_invoice: null };
const early = { sale: { brand: "TARAVILLE", status: "reserved" } }, bookingTasks = [task("prepare-payment"), task("issue-booking-invoice")];
assert.equal(brief(points([], bookingTasks, { ...early, reservation })), "booking:600/1000:0:-:- contract:6000/6000:0:-:-");
assert.equal(brief(points([], bookingTasks, { ...early, reservation: { ...reservation, booking_contract_id: "c" } })), "booking:600/1000:0:prepare-payment:issue-booking-invoice contract:6000/6000:0:-:-");

const signed = [row(1, "เงินจอง", "1000", { credit_cents: "1000", net_cents: "0" }), row(2, "วันทำสัญญา", "6000"), row(3, "เงินดาวน์งวด 1", "50", { balance: { outstanding_cents: "0" } }),
  row(4, "เงินดาวน์งวด 2", "50"), row(5, "เงินดาวน์งวด 3", "50"), row(6, "ยอดคงเหลือ", "9000")];
const tasks = [task("prepare-instalment", "r2"), task("issue-invoice", "r2"), task("receive-down-payment"), task("issue-invoice", "r4"), task("issue-invoice", "r5"), task("transfer-amount")];
assert.equal(brief(points(signed, tasks)), "booking:0/1000:0:-:- contract:6000/6000:0:prepare-instalment:r2 down:100/150:0:receive-down-payment:r4 transfer:9000/9000:0:-:-");
assert.match(points(signed, tasks)[3].note ?? "", /คิดยอดวันโอนก่อน/);
// One open invoice per point: the next down payment is not offered while one waits.
const waiting = points(signed.map(item => item.id === "r4" ? { ...item, invoice_document_id: "paper", invoice_due_date: "2026-12-25" } : item), tasks)[2];
assert.deepEqual([waiting.issue, waiting.invoices[0].number, waiting.invoices[0].dueDate, waiting.invoices[0].outstanding], [undefined, "TRV-I69-0001", "2026-12-25", "50"]);
// The transfer day is one invoice over several rows.
const day = [row(6, "ยอดคงเหลือ", "9000", { invoice_document_id: "paper" }), row(7, "ค่าโอนกรรมสิทธิ์", "30", { charge_kind: "transfer", invoice_document_id: "paper" })];
const [transfer] = points(day, [task("receive-transfer-day")], { finance: { documents: [{ id: "paper", number: "N", kind: "invoice", state: "issued" }, { id: "s", kind: "settlement", state: "issued" }] } });
assert.deepEqual([transfer.outstanding, transfer.invoices.length, transfer.invoices[0].outstanding, transfer.note], ["9030", 1, "9030", undefined]);
assert.equal(points(signed, tasks, { sale: { brand: "TARAVILLE", status: "cancelled" } }).length, 0);
assert.equal(points(signed, tasks, { sale: { brand: "BAAN_KUNAPAP", status: "contracted" } }).length, 0);
console.log("collection points ok");
