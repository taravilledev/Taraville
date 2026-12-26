import assert from "node:assert/strict";
import { loadWith } from "../../../lib/load-for-check.mjs";

type Task = { key: string; count: number; href: string; title?: string; note?: string; age?: { tone: string; text: string } };
const { taskGroups } = loadWith({ "server-only": {} })("app/(backoffice)/dashboard/task-rows.ts") as { taskGroups: (brand: string, reads: unknown) => { title: string; tasks: Task[] }[] };
const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
const idle = { overdue: 0, pending: 0, quotation: 0, signature: 0, acceptance: 0 };
const project = (id: string, work: object) => ({ id, code: id.toUpperCase(), customer: `ลูกค้า ${id}`, ...idle, ...work });
const overview = { due: [], stageSince: {} };
const tasks = (brand: string, reads: object) => taskGroups(brand, { work: [], overview, queue: [], ...reads }).flatMap(group => group.tasks);

// Nothing waiting, and reads that failed or were not asked for: no line, and no empty group.
assert.equal(taskGroups("", { work: [project("a", {})], overview, queue: null, enquiries: null, costs: null, bills: null, goods: null }).length, 0);

// The oldest is named, the count is of projects, and the brand stays in the link.
const [pending] = tasks("TARAVILLE", { work: [project("a", { pending: 1 }), project("b", { pending: 3 })],
  queue: [{ case_id: "a", kind: "payment_pending", since: ago(2) }, { case_id: "b", kind: "payment_pending", since: ago(5) }, { case_id: "a", kind: "acceptance", since: ago(90) }] });
assert.deepEqual([pending.count, pending.title, pending.age?.text, pending.href], [2, "ลูกค้า b", "รอ 5 วัน", "/sales?attention=pending&brand=TARAVILLE#projects-title"]);

// No start date, no age: an inspection is listed without one, and a failed queue read keeps the count.
const [acceptance] = tasks("", { work: [project("a", { acceptance: 1 })], overview: { due: [], stageSince: { a: { quotation: null, signature: null, acceptance: null } } } });
assert.deepEqual([acceptance.count, acceptance.age], [1, undefined]);
const [undated] = tasks("", { work: [project("a", { pending: 1 })], queue: null });
assert.deepEqual([undated.count, undated.age], [1, undefined]);

// A bill due today is not overdue; the longest overdue one is named with its amount.
const bill = (days: number, customer: string) => ({ due_date: ago(days).slice(0, 10), customer, label: "งวดที่ 1", outstanding: "350000" });
const [overdue] = tasks("", { work: [project("a", { overdue: 1 })], overview: { due: [bill(0, "วันนี้"), bill(3, "สาม"), bill(9, "เก้า")], stageSince: {} } });
assert.deepEqual([overdue.title, overdue.note, overdue.age?.tone], ["เก้า งวดที่ 1", "3,500.00 บาท", "fix"]);

// Only enquiries nobody took, of the chosen brand; only drafts among the bills; lists arrive newest first.
const enquiry = (status: string, brand: string, days: number) => ({ status, brand, full_name: `${brand} ${days}`, message: "", submitted_at: ago(days), is_stale: days > 1 });
const [asked] = tasks("BAAN_KUNAPAP", { enquiries: [enquiry("new", "BAAN_KUNAPAP", 1), enquiry("new", "BAAN_KUNAPAP", 4), enquiry("claimed", "BAAN_KUNAPAP", 8), enquiry("new", "TARAVILLE", 9)] });
assert.deepEqual([asked.count, asked.title, asked.age?.tone], [2, "BAAN_KUNAPAP 4", "fix"]);
const [draft] = tasks("", { bills: [{ state: "draft", supplier_name: "ใหม่", bill_date: ago(1) }, { state: "draft", supplier_name: null, bill_date: null }, { state: "confirmed", supplier_name: "ยืนยัน", bill_date: ago(30) }] });
assert.deepEqual([draft.count, draft.title, draft.age], [2, "ยังไม่ระบุผู้ขาย", undefined]);
