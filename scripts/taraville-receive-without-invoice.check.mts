import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { localEnvironment } from "./dev-local.mjs";
// @ts-expect-error Node runs this check directly.
import { printedPaper } from "./taraville-contract-paper.mts";

// ADR 0091 over real PostgREST with staff JWTs: money received before any invoice, in one action, and an invoice cancelled while it holds no money.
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
  const email = `tvnoinvoice_${name}@staff.taraville.invalid`;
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
const preparer = await actor("preparer", "sale"); // may prepare money but not confirm it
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

// ---- Fixture: one Lead, two plots, an issuer in test mode.
const lead = randomUUID(), development = randomUUID(), unit = randomUUID(), spare = randomUUID();
sql(`insert into public.leads(id,brand,first_name,last_name,phone,owner_id,created_by,create_request_id,create_payload_hash,privacy_mode)
values('${lead}','TARAVILLE','Synthetic Reserve','Check','0000000000','${executive.id}','${executive.id}','${randomUUID()}',repeat('0',64),'synthetic');
insert into private.sales_developments(id,name,created_by) values('${development}','Synthetic transfer ${development.slice(0, 8)}','${executive.id}');
insert into private.sales_units(id,development_id,code,list_price_cents,created_by) values('${unit}','${development}','R1',1000000,'${executive.id}'),
  ('${spare}','${development}','R2',1200000,'${executive.id}')`);
const issuerVersion = Number(sql("select coalesce((select version from private.sales_issuers where brand='TARAVILLE'),0)"));
ok(await rpc("sales_save_issuer", executive, { p_brand: "TARAVILLE", p_version: issuerVersion, p_request_id: randomUUID(),
  p_input: { legal_name: "SYNTHETIC DEV ISSUER", address: "Local testing only", contract_text: "SYNTHETIC DEV PROPERTY CONTRACT" } }));
sql("update private.sales_issuers set is_synthetic=true where brand='TARAVILLE'");

const version = async (id: unknown) => Number(ok(await rpc("sales_case_detail", staff, { p_case_id: id })).version);
const open = async () => ok(await rpc("sales_create_case", staff, { p_lead_id: lead, p_project_id: null, p_unit_id: unit, p_customer_id: null, p_request_id: randomUUID() })).id;
const summarise = async (id: unknown, input: Record<string, unknown> = {}) => rpc("sales_save_booking_summary", staff, { p_case_id: id, p_version: await version(id),
  p_request_id: randomUUID(), p_input: { payment_method: "cash", booking_cents: "10000", ...input } });
const reserve = async (id: unknown, summary: unknown, patch: Record<string, unknown> = {}) => rpc("sales_confirm_reservation", staff, { p_case_id: id,
  p_version: await version(id), p_summary_id: summary, p_has_id_card: true, p_has_house_registration: true, p_request_id: randomUUID(), ...patch });


// A signed sale: booking 10,000 paid, contract-day 20,000, twelve down payments of 5,000, balance 910,000 (cents).
const sale = await open();
const summary = ok(await summarise(sale, { booking_cents: "10000", contract_cents: "20000", down_cents: "60000", down_count: 12, down_date: "2026-08-31" })).document_id;
ok(await reserve(sale, summary));
const prepared = ok(await rpc("sales_prepare_payment", staff, { p_case_id: sale, p_version: await version(sale), p_request_id: randomUUID(),
  p_input: { kind: "booking", amount_cents: "10000", method: "cash", paid_date: "2026-11-11", payer_name: "Synthetic payer", description: "Synthetic booking" } }));
ok(await rpc("sales_confirm_payment", staff, { p_payment_request_id: prepared.payment_request_id, p_version: await version(sale), p_funds_confirmed: true, p_request_id: randomUUID() }));
const proof = `${sale}/agreement/${randomUUID()}.png`;
assert.equal((await upload(staff, proof)).status, 200);
ok(await rpc("sales_save_property_contract_form", executive, { p_case_id: sale, p_version: await version(sale), p_request_id: randomUUID(), ...printedPaper() }));
ok(await rpc("sales_sign_property_contract", executive, { p_case_id: sale, p_version: await version(sale), p_summary_id: summary, p_down_count: 12,
  p_evidence_path: proof, p_request_id: randomUUID() }));
type Row = { id: string; label: string; gross_cents: string; charge_kind: string; is_active: boolean; merged_cents: string | null; plan_date: string | null;
  invoice_id: string | null; invoice_document_id: string | null; balance: { outstanding_cents: string; allocated_cents: string } | null };
const rows = async () => ok(await rpc("sales_agreement_detail", staff, { p_case_id: sale })).instalments as Row[];
const downs = async () => (await rows()).filter(row => row.label.startsWith("เงินดาวน์"));
const paid = async () => (await downs()).map(row => Number(row.balance?.allocated_cents ?? 0));
const contractDay = async () => (await rows()).find(row => row.label === "วันทำสัญญา")!;
const papers = (state: string) => Number(sql(`select count(*) from private.sales_documents where case_id='${sale}' and kind='invoice' and state='${state}'`));
const receipts = () => Number(sql(`select count(*) from private.sales_receipts where case_id='${sale}' and is_active`));
const money = (amount: string, patch: Record<string, unknown> = {}) => ({ kind: "instalment", invoice_id: "", amount_cents: amount, method: "cash",
  paid_date: "2026-11-12", payer_name: "Synthetic payer", description: "Synthetic money", ...patch });
const prepare = async (input: Record<string, unknown>, user = staff) => rpc("sales_prepare_payment", user, { p_case_id: sale, p_version: await version(sale), p_request_id: randomUUID(), p_input: input });
const receive = async (input: Record<string, unknown>, user = staff, patch: Record<string, unknown> = {}) => rpc("sales_receive_payment", user, { p_case_id: sale,
  p_version: await version(sale), p_input: input, p_funds_confirmed: true, p_request_id: randomUUID(), ...patch });
const issue = async (row: string) => ok(await rpc("sales_issue_invoice", executive, { p_instalment_id: row, p_version: await version(sale), p_due_date: "2026-12-31", p_request_id: randomUUID() }));
const cancel = async (invoice: unknown, user = executive, reason = "Synthetic mistake") => rpc("sales_cancel_invoice", user, { p_document_id: invoice, p_version: await version(sale), p_reason: reason, p_request_id: randomUUID() });
const withdraw = async (request: unknown) => ok(await rpc("sales_reject_pending_payment", staff, { p_payment_request_id: request, p_version: await version(sale), p_reason: "Synthetic withdrawal", p_request_id: randomUUID() }));
const day = (await contractDay()).id;

// Someone who may not confirm money is refused the one-step receive, and their money waits in the pending list.
ok(await rpc("sales_set_capability", executive, { p_staff_id: preparer.id, p_action: "financial.confirm", p_enabled: false, p_scope: "all", p_request_id: randomUUID() }));
refused(await receive(money("5000", { instalment_id: day }), preparer), "sales_permission_denied");
const waiting = ok(await prepare(money("5000", { instalment_id: day }), preparer)).payment_request_id;
assert.equal(sql(`select state from private.sales_payment_requests where id='${waiting}'`), "pending");
assert.equal(receipts(), 1); // the booking only
assert.equal((await contractDay()).balance?.allocated_cents, "0");
await withdraw(waiting);
assert.equal((await contractDay()).balance, null, "withdrawing the only money closes the row it opened");
console.log("ok: money waits for someone who may confirm it");

// One action: contract-day money with no invoice.
refused(await receive(money("5000", { instalment_id: day }), staff, { p_funds_confirmed: false }), "actual_funds_confirmation_required");
assert.equal((await contractDay()).balance, null, "a refused receive leaves nothing behind");
refused(await receive(money("20001", { instalment_id: day })), "payment_exceeds_outstanding");
refused(await receive(money("100", { instalment_id: randomUUID() })), "instalment_unavailable");
refused(await receive(money("100", { instalment_id: (await downs())[0].id })), "instalment_unavailable");
const once = { p_version: await version(sale), p_request_id: randomUUID() };
const first = ok(await receive(money("5000", { instalment_id: day }), staff, once));
assert.deepEqual(ok(await receive(money("5000", { instalment_id: day }), staff, once)), first, "the same request is not received twice");
assert.equal((await contractDay()).balance?.allocated_cents, "5000");
assert.equal((await contractDay()).invoice_id, null);
assert.deepEqual([papers("issued"), receipts()], [0, 2]);
console.log("ok: contract-day money received in one step without an invoice");

// An invoice issued by mistake is cancelled; the earlier money stays, the number stays, and a new one can be issued.
await issue(day);
const { invoice_id: row, invoice_document_id: wrong } = await contractDay();
assert.ok(wrong);
refused(await cancel(wrong, executive, " "), "invoice_cancel_reason_required");
const held = ok(await prepare(money("1000", { invoice_id: row }))).payment_request_id;
refused(await cancel(wrong), "invoice_has_payment");
await withdraw(held);
ok(await cancel(wrong));
assert.equal((await contractDay()).invoice_id, null);
assert.equal((await contractDay()).balance?.allocated_cents, "5000");
assert.deepEqual([papers("issued"), papers("cancelled")], [0, 1]);
refused(await cancel(wrong), "invoice_has_payment");
await issue(day);
ok(await receive(money("1000", { invoice_id: (await contractDay()).invoice_id })));
refused(await cancel((await contractDay()).invoice_document_id), "invoice_has_payment");
ok(await receive(money("14000", { invoice_id: (await contractDay()).invoice_id })));
assert.equal((await contractDay()).balance?.outstanding_cents, "0");
console.log("ok: an invoice is cancelled only while it holds no money");

// Down payments use the same one step; an untouched invoice cancels fully.
ok(await receive(money("7000", { is_down: true })));
assert.deepEqual((await paid()).slice(0, 3), [5000, 2000, 0]);
const third = (await downs())[2].id;
await issue(third);
ok(await cancel((await downs())[2].invoice_document_id));
assert.equal((await downs())[2].balance, null);
assert.equal((await downs())[2].id, third);
console.log("ok: down payments are received in one step");
