import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { localEnvironment } from "./dev-local.mjs";
// @ts-expect-error Node runs this check directly.
import { printedPaper } from "./taraville-contract-paper.mts";

// ADR 0091 over real PostgREST with staff JWTs: one invoice for the booking, one for the whole transfer day, and what a short transfer-day payment clears first.
// Synthetic fixtures, local stack only, no app needed.
assert.equal(process.argv.length, 2);
const status: Record<string, string> = JSON.parse(execFileSync("supabase", ["status", "--output", "json"], {
  encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
}));
const local = localEnvironment(status);
const database = new URL(status.DB_URL);
assert.equal(database.hostname, "127.0.0.1");
assert.equal(database.port, "54322");
const admin = createClient(local.NEXT_PUBLIC_SUPABASE_URL, status.SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
function sql(query: string) {
  return execFileSync("psql", ["-X", "-h", database.hostname, "-p", database.port, "-U", decodeURIComponent(database.username), "-d", database.pathname.slice(1),
    "-v", "ON_ERROR_STOP=1", "-At", "-c", query], { encoding: "utf8", env: { ...process.env, PGPASSWORD: decodeURIComponent(database.password) }, stdio: ["ignore", "pipe", "pipe"] }).trim();
}
const listed = await admin.auth.admin.listUsers({ perPage: 1000 });
assert.equal(listed.error, null);
async function actor(name: string, role: "sale" | "executive") {
  const email = `tvpoints_${name}@staff.taraville.invalid`;
  const password = `LocalOnly-${randomUUID()}`;
  const existing = listed.data.users.find(user => user.email === email);
  const result = existing ? await admin.auth.admin.updateUserById(existing.id, { password, email_confirm: true })
    : await admin.auth.admin.createUser({ email, password, email_confirm: true });
  assert.equal(result.error, null);
  const id = result.data.user?.id;
  assert.ok(id && /^[\da-f-]{36}$/.test(id));
  sql(`update public.staff set role='${role}',full_name='Synthetic ${name}',is_active=true where id='${id}'`);
  sql(`delete from private.sales_capabilities where staff_id='${id}'`); // a default Staff holds no per-person rows
  const session = await admin.auth.signInWithPassword({ email, password });
  assert.equal(session.error, null);
  assert.ok(session.data.session);
  return { id, token: session.data.session.access_token };
}
const executive = await actor("executive", "executive");
const staff = await actor("staff", "sale");
type Actor = typeof staff;
async function rpc(name: string, user: Actor, payload: Record<string, unknown> = {}) {
  const response = await fetch(`${local.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/rpc/${name}`, { method: "POST", headers: {
    apikey: local.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, "Content-Type": "application/json", Authorization: `Bearer ${user.token}` },
    body: JSON.stringify(payload), signal: AbortSignal.timeout(15000) });
  return { status: response.status, body: await response.json() as Record<string, unknown> };
}
type Result = Awaited<ReturnType<typeof rpc>>;
const ok = (result: Result) => { assert.equal(result.status, 200, JSON.stringify(result.body)); return result.body; };
const refused = (result: Result, message: string) => { assert.ok(result.status >= 400, JSON.stringify(result.body)); assert.equal(result.body.message, message); };
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jS1sAAAAASUVORK5CYII=", "base64");
const upload = (user: Actor, path: string) => fetch(`${local.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/sales-evidence/${path}`, { method: "POST",
  headers: { apikey: local.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${user.token}`, "Content-Type": "image/png", "x-upsert": "false" },
  body: new Uint8Array(png).buffer });

// ---- Fixture: four Leads with a 1,900,000-baht house each, an issuer in test mode.
const development = randomUUID();
const houses = [0, 1, 2, 3].map(() => ({ lead: randomUUID(), unit: randomUUID() }));
sql(`insert into private.sales_developments(id,name,created_by) values('${development}','Synthetic points ${development.slice(0, 8)}','${executive.id}')`);
houses.forEach(({ lead, unit }, index) => sql(`insert into public.leads(id,brand,first_name,last_name,phone,owner_id,created_by,create_request_id,create_payload_hash,privacy_mode)
values('${lead}','TARAVILLE','Synthetic Points','Check','0000000000','${executive.id}','${executive.id}','${randomUUID()}',repeat('0',64),'synthetic');
insert into private.sales_units(id,development_id,code,list_price_cents,created_by) values('${unit}','${development}','P${index}',190000000,'${executive.id}')`));
const issuerVersion = Number(sql("select coalesce((select version from private.sales_issuers where brand='TARAVILLE'),0)"));
ok(await rpc("sales_save_issuer", executive, { p_brand: "TARAVILLE", p_version: issuerVersion, p_request_id: randomUUID(),
  p_input: { legal_name: "SYNTHETIC DEV ISSUER", address: "Local testing only", contract_text: "SYNTHETIC DEV PROPERTY CONTRACT" } }));
sql("update private.sales_issuers set is_synthetic=true where brand='TARAVILLE'");


const version = async (id: unknown) => Number(ok(await rpc("sales_case_detail", staff, { p_case_id: id })).version);
const onCase = async (name: string, id: unknown, payload: Record<string, unknown> = {}, user = executive) =>
  rpc(name, user, { p_case_id: id, p_version: await version(id), p_request_id: randomUUID(), ...payload });
const money = (kind: string, amount: string, patch: Record<string, unknown> = {}) => ({ kind, amount_cents: amount, method: "cash", paid_date: "2026-11-11",
  payer_name: "Synthetic payer", description: "Synthetic payment", ...patch });
const receive = (id: unknown, input: Record<string, unknown>) => onCase("sales_receive_payment", id, { p_input: input, p_funds_confirmed: true });
const cancel = async (id: unknown, document: unknown) => rpc("sales_cancel_invoice", executive, { p_document_id: document, p_version: await version(id), p_reason: "Synthetic mistake", p_request_id: randomUUID() });
const document = async (id: unknown) => ok(await rpc("sales_document_detail", staff, { p_document_id: id })) as unknown as { state: string; payload: Record<string, never>; lines: { label: string; amount_cents: string }[] | null };
type Reservation = { booking_contract_id: string; booking_invoice: { document_id: string; outstanding_cents: string; can_cancel: boolean } | null };
const reservation = async (id: unknown) => ok(await rpc("sales_reservation_detail", executive, { p_case_id: id })) as unknown as Reservation;
const reserve = async (id: unknown, booking: string) => {
  const summary = ok(await onCase("sales_save_booking_summary", id, { p_input: { payment_method: "cash", booking_cents: booking, contract_cents: "6000000", down_cents: "0" } }, staff)).document_id;
  ok(await onCase("sales_confirm_reservation", id, { p_summary_id: summary, p_has_id_card: true, p_has_house_registration: true }, staff));
  return summary;
};
const overview = async () => ok(await rpc("sales_dashboard_overview", executive, { p_brand: "TARAVILLE" }));
const report = async () => Number((await overview()).received);
const due = async (id: unknown) => ((await overview()).due as { case_id: string; label: string; outstanding: string }[]).filter(row => row.case_id === id).map(row => `${row.label}:${row.outstanding}`);
const invoice = { p_due_date: new Date().toISOString().slice(0, 10) };
const longDue = { p_due_date: "2020-01-01" }; // first in the six-line due list

// ---- The booking invoice: a paper only, paid by booking money.
const sale = ok(await rpc("sales_create_case", staff, { p_lead_id: houses[0].lead, p_project_id: null, p_unit_id: houses[0].unit, p_customer_id: null, p_request_id: randomUUID() })).id;
refused(await onCase("sales_issue_booking_invoice", sale, invoice), "reservation_contract_required");
await reserve(sale, "500000");
refused(await onCase("sales_issue_booking_invoice", sale, { p_due_date: null }), "invoice_due_date_required");
const once = { ...invoice, p_version: await version(sale), p_request_id: randomUUID() };
const stale = ok(await onCase("sales_issue_booking_invoice", sale, once)).document_id;
assert.equal(ok(await onCase("sales_issue_booking_invoice", sale, once)).document_id, stale, "the same request issues one paper");
refused(await onCase("sales_issue_booking_invoice", sale, invoice), "invoice_already_issued");
const summary = await reserve(sale, "1000000");
assert.equal((await document(stale)).state, "cancelled", "a new reservation contract cancels the invoice of the old one");
assert.equal((await reservation(sale)).booking_invoice, null);
const mistake = ok(await onCase("sales_issue_booking_invoice", sale, invoice)).document_id;
const held = ok(await onCase("sales_prepare_payment", sale, { p_input: money("booking", "400000") })).payment_request_id;
refused(await cancel(sale, mistake), "invoice_has_payment");
ok(await rpc("sales_reject_pending_payment", executive, { p_payment_request_id: held, p_version: await version(sale), p_reason: "Synthetic", p_request_id: randomUUID() }));
ok(await cancel(sale, mistake));
const booking = ok(await onCase("sales_issue_booking_invoice", sale, longDue)).document_id;
assert.deepEqual(await due(sale), ["เงินจอง:1000000"]);
ok(await receive(sale, money("booking", "400000")));
assert.deepEqual([(await reservation(sale)).booking_invoice?.outstanding_cents, (await reservation(sale)).booking_invoice?.can_cancel], ["600000", false]);
refused(await cancel(sale, booking), "invoice_has_payment");
ok(await receive(sale, money("booking", "600000")));
assert.equal((await reservation(sale)).booking_invoice?.outstanding_cents, "0");
assert.deepEqual(await due(sale), []);
console.log("ok: the booking has one invoice, paid by booking money");

// ---- Contract signed: booking 10,000, contract day 60,000, balance 1,830,000 baht.
async function sign(id: unknown, summaryId: unknown) {
  const proof = `${id}/agreement/${randomUUID()}.png`;
  assert.equal((await upload(staff, proof)).status, 200);
  ok(await onCase("sales_save_property_contract_form", id, printedPaper()));
  ok(await onCase("sales_sign_property_contract", id, { p_summary_id: summaryId, p_down_count: 0, p_evidence_path: proof }));
}
const setTransfer = (id: unknown, patch: Record<string, unknown> = {}) => onCase("sales_set_transfer_amount", id, { p_transfer_fee_cents: "2000000", p_meter_cents: "1500000", p_freebies_difference_cents: "0", p_note: "Synthetic", ...patch });
type Row = { label: string; is_active: boolean; charge_kind: string; net_cents: string; invoice_document_id: string | null; can_cancel_invoice: boolean; balance: { outstanding_cents: string } | null };
const rows = async (id: unknown) => (ok(await rpc("sales_agreement_detail", staff, { p_case_id: id })).instalments as Row[]).filter(row => row.is_active && (row.charge_kind === "transfer" || row.label === "ยอดคงเหลือ"));
const owed = async (id: unknown) => (await rows(id)).map(row => Number(row.balance?.outstanding_cents ?? row.net_cents) / 100);
const transfer = (amount: string, first?: string) => money("instalment", amount, { is_transfer: true, clears_first: first ?? null });
await sign(sale, summary);
assert.equal((await reservation(sale)).booking_invoice, null, "no booking invoice is open after the contract");
refused(await onCase("sales_issue_transfer_invoice", sale, invoice), "transfer_amount_required");
refused(await receive(sale, transfer("100", "house")), "transfer_payment_unavailable");
ok(await setTransfer(sale));
assert.deepEqual(await owed(sale), [1830000, 20000, 15000]);

// ---- One paper for the whole transfer day.
const wrong = ok(await onCase("sales_issue_transfer_invoice", sale, invoice)).document_id;
assert.deepEqual((await rows(sale)).map(row => [row.invoice_document_id, row.can_cancel_invoice]), [[wrong, true], [wrong, true], [wrong, true]]);
refused(await onCase("sales_issue_transfer_invoice", sale, invoice), "invoice_already_issued");
ok(await cancel(sale, wrong));
assert.deepEqual((await rows(sale)).map(row => row.balance), [null, null, null], "cancelling the paper frees every row on it");
// The over-loan tax is one more line on the same paper; setting the amount again without it takes the line away.
ok(await setTransfer(sale, { p_over_loan_cents: "24000000", p_over_loan_tax_cents: "1032000" }));
const taxed = ok(await onCase("sales_issue_transfer_invoice", sale, invoice)).document_id;
const taxedPaper = (await document(taxed)).payload as unknown as { lines: { label: string; amount_cents: string }[]; net_cents: string };
assert.deepEqual(taxedPaper.lines.at(-1), { label: "ภาษีส่วนต่าง", amount_cents: "1032000" });
assert.equal(taxedPaper.net_cents, "187532000");
refused(await setTransfer(sale), "balance_already_billed");
ok(await cancel(sale, taxed));
ok(await setTransfer(sale));
assert.deepEqual(await owed(sale), [1830000, 20000, 15000]);
const paper = ok(await onCase("sales_issue_transfer_invoice", sale, longDue)).document_id;
assert.deepEqual(await due(sale), ["ยอดชำระวันโอน:186500000"], "one paper is one line in the due list");
const { payload } = await document(paper) as unknown as { payload: { lines: { label: string; amount_cents: string }[]; net_cents: string } };
assert.deepEqual(payload.lines.map(line => line.label), ["ยอดคงเหลือ", "ค่าโอนกรรมสิทธิ์", "ค่ามิเตอร์น้ำและไฟฟ้า"]);
assert.equal(payload.lines.reduce((sum, line) => sum + Number(line.amount_cents), 0), Number(payload.net_cents));
assert.equal(payload.net_cents, "186500000");
console.log("ok: the transfer day prints one invoice whose total equals its rows");

// ---- 1,830,000 against 1,865,000.
refused(await receive(sale, transfer("183000000")), "clears_first_required");
refused(await receive(sale, transfer("186500001")), "payment_exceeds_outstanding");
refused(await receive(sale, transfer("100", "meters")), "invalid_payment");
refused(await receive(sale, money("booking", "100", { clears_first: "house" })), "invalid_payment");
const pending = ok(await onCase("sales_prepare_payment", sale, { p_input: transfer("183000000", "house") })).payment_request_id;
refused(await cancel(sale, paper), "invoice_has_payment");
const waiting = (ok(await rpc("sales_financial_detail", staff, { p_case_id: sale })).pending as { is_transfer: boolean; clears_first: string }[])[0];
assert.deepEqual([waiting.is_transfer, waiting.clears_first], [true, "house"], "the confirmer sees the choice");
const receipt = ok(await rpc("sales_confirm_payment", executive, { p_payment_request_id: pending, p_version: await version(sale), p_funds_confirmed: true, p_request_id: randomUUID() })).document_id;
assert.deepEqual(await owed(sale), [0, 20000, 15000], "house first leaves 35,000 on the charges");
assert.deepEqual((await document(receipt)).lines, [{ label: "ยอดคงเหลือ", amount_cents: "183000000" }]);

// The same receipt corrected to less: the money is spread again and the new receipt lists it.
const fix = `${sale}/payment/${randomUUID()}.png`;
assert.equal((await upload(staff, fix)).status, 200);
const fixed = ok(await rpc("sales_correct_payment", executive, { p_document_id: receipt, p_version: await version(sale), p_amount_cents: "182000000", p_reason: "Synthetic slip", p_evidence_path: fix, p_request_id: randomUUID() })).document_id;
assert.deepEqual(await owed(sale), [10000, 20000, 15000]);
assert.deepEqual((await document(fixed)).lines, [{ label: "ยอดคงเหลือ", amount_cents: "182000000" }]);
ok(await receive(sale, transfer("4500000"))); // the rest, in full: no choice needed
assert.deepEqual(await owed(sale), [0, 0, 0]);
refused(await onCase("sales_issue_transfer_invoice", sale, invoice), "nothing_to_bill");
console.log("ok: a short payment clears the house first, and a corrected one is spread again");

// ---- A closed sale: a corrected receipt reopens the transfer day, and the rest can be received, but nothing new is billed.
const correct = async (id: unknown, document: unknown, amount: string) => { const path = `${id}/payment/${randomUUID()}.png`;
  assert.equal((await upload(staff, path)).status, 200);
  return ok(await rpc("sales_correct_payment", executive, { p_document_id: document, p_version: await version(id), p_amount_cents: amount, p_reason: "Synthetic slip", p_evidence_path: path, p_request_id: randomUUID() })).document_id; };
sql(`update private.sales_cases set status='completed' where id='${sale}'`); // only the money rule is under test
await correct(sale, fixed, "181000000");
assert.deepEqual(await owed(sale), [10000, 0, 0]);
refused(await onCase("sales_issue_transfer_invoice", sale, invoice), "transfer_amount_required");
ok(await receive(sale, transfer("1000000")));
assert.deepEqual(await owed(sale), [0, 0, 0]);
console.log("ok: a closed sale can still have its transfer-day receipt corrected and the rest received");

const other = ok(await rpc("sales_create_case", staff, { p_lead_id: houses[1].lead, p_project_id: null, p_unit_id: houses[1].unit, p_customer_id: null, p_request_id: randomUUID() })).id;
const otherSummary = await reserve(other, "1000000");
ok(await receive(other, money("booking", "1000000")));
await sign(other, otherSummary);
ok(await setTransfer(other));
const before = await report();
const mixed = ok(await receive(other, transfer("183000000", "charges"))).document_id;
assert.deepEqual(await owed(other), [35000, 0, 0], "charges first leaves 35,000 on the house");
assert.deepEqual((await document(mixed)).lines?.map(line => Number(line.amount_cents) / 100), [1795000, 20000, 15000]);
assert.equal((await report()) - before, 179500000, "house income leaves the transfer charges out");
const rest = ok(await onCase("sales_issue_transfer_invoice", other, invoice)).document_id;
assert.equal((await document(rest)).payload.net_cents, "3500000", "a paper issued late asks only for what is left");
console.log("ok: a short payment clears the charges first, and reports keep house income apart");

// ---- A changed plot or a closed sale takes the open booking invoice with it.
const moved = ok(await rpc("sales_create_case", staff, { p_lead_id: houses[2].lead, p_project_id: null, p_unit_id: houses[2].unit, p_customer_id: null, p_request_id: randomUUID() })).id;
const evidence = async () => { const path = `${moved}/agreement/${randomUUID()}.png`; assert.equal((await upload(staff, path)).status, 200); return path; };
await reserve(moved, "1000000");
const beforeMove = ok(await onCase("sales_issue_booking_invoice", moved, invoice)).document_id;
ok(await onCase("sales_change_reserved_unit", moved, { p_unit_id: houses[3].unit, p_price_cents: "190000000", p_reason: "Synthetic move", p_evidence_path: await evidence() }));
assert.equal((await document(beforeMove)).state, "cancelled");
await reserve(moved, "1000000");
const beforeClose = ok(await onCase("sales_issue_booking_invoice", moved, invoice)).document_id;
ok(await onCase("sales_close_case", moved, { p_retained_cents: "0", p_reason: "Synthetic cancel", p_agreement_text: "Synthetic cancel", p_evidence_path: await evidence() }));
assert.equal((await document(beforeClose)).state, "cancelled");
console.log("ok: a changed plot or a closed sale cancels the open booking invoice");
