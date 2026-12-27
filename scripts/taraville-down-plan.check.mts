import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { localEnvironment } from "./dev-local.mjs";
// @ts-expect-error Node runs this check directly.
import { printedPaper } from "./taraville-contract-paper.mts";

// ADR 0090 over real PostgREST with staff JWTs: one receipt over several down payments, and the unpaid rest moving into the balance.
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
  const email = `tvdownplan_${name}@staff.taraville.invalid`;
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
  invoice_id: string | null; balance: { outstanding_cents: string; allocated_cents: string } | null };
const rows = async () => ok(await rpc("sales_agreement_detail", staff, { p_case_id: sale })).instalments as Row[];
const downs = async () => (await rows()).filter(row => row.label.startsWith("เงินดาวน์"));
const paid = async () => (await downs()).map(row => Number(row.balance?.allocated_cents ?? 0));
const balance = async () => (await rows()).find(row => row.label === "ยอดคงเหลือ")!;
const price = () => sql(`select net_price_cents from private.sales_cases where id='${sale}'`);
const total = () => sql(`select sum(gross_cents) from private.sales_instalments where case_id='${sale}' and is_active and charge_kind='house'`);
const prepare = async (amount: string, patch: Record<string, unknown> = {}) => rpc("sales_prepare_payment", staff, { p_case_id: sale, p_version: await version(sale), p_request_id: randomUUID(),
  p_input: { kind: "instalment", is_down: true, invoice_id: "", amount_cents: amount, method: "cash", paid_date: "2026-11-12", payer_name: "Synthetic payer", description: "Synthetic down", ...patch } });
const confirm = async (request: unknown) => rpc("sales_confirm_payment", staff, { p_payment_request_id: request, p_version: await version(sale), p_funds_confirmed: true, p_request_id: randomUUID() });
const receive = async (amount: string) => ok(await confirm(ok(await prepare(amount)).payment_request_id));
const change = async (name: "merge" | "restore", user = executive) => rpc(`sales_${name}_down_payments`, user, { p_case_id: sale, p_version: await version(sale), p_request_id: randomUUID() });

// Twelve instalments of 5,000, dated monthly from the appointment in the summary.
assert.equal((await downs()).length, 12);
assert.deepEqual((await downs()).slice(0, 7).map(row => row.plan_date), ["2026-08-31", "2026-09-30", "2026-10-31", "2026-11-30", "2026-12-31", "2027-01-31", "2027-02-28"]);
assert.equal((await balance()).plan_date, null);

// One receipt covers instalments 1, 2 and part of 3; nothing counts before it is confirmed.
refused(await prepare("60001"), "payment_exceeds_down_plan");
refused(await prepare("100", { invoice_id: randomUUID() }), "down_payment_unavailable");
refused(await prepare("100", { kind: "unallocated" }), "invalid_payment");
const pending = ok(await prepare("12000")).payment_request_id;
assert.deepEqual((await paid()).slice(0, 4), [0, 0, 0, 0]);
refused(await change("merge"), "down_payment_pending");
const receipt = ok(await confirm(pending));
assert.deepEqual((await paid()).slice(0, 4), [5000, 5000, 2000, 0]);
await receive("7000");
assert.deepEqual((await paid()).slice(0, 5), [5000, 5000, 5000, 4000, 0]);
assert.equal(sql(`select count(*) from private.sales_receipts where case_id='${sale}' and is_active`), "3"); // booking + two
// ADR 0091: receiving money issues no invoice and uses no invoice number.
const papers = () => Number(sql(`select count(*) from private.sales_documents where case_id='${sale}' and kind='invoice'`));
assert.equal(papers(), 0);
assert.deepEqual((await downs()).slice(0, 4).map(row => row.invoice_id), [null, null, null, null]);
console.log("ok: one receipt spreads over several instalments, oldest first, with no invoice");

// A corrected receipt is spread again: 12,000 was really 9,000, so 16,000 is held in all.
const correct = async (document: unknown, amount: string) => {
  const path = `${sale}/payment/${randomUUID()}.png`;
  assert.equal((await upload(staff, path)).status, 200);
  return rpc("sales_correct_payment", executive, { p_document_id: document, p_version: await version(sale), p_amount_cents: amount,
    p_reason: "Synthetic correction", p_evidence_path: path, p_request_id: randomUUID() });
};
refused(await correct(receipt.document_id, "90000"), "payment_exceeds_down_plan");
const corrected = ok(await correct(receipt.document_id, "9000"));
assert.equal((await paid()).reduce((sum, value) => sum + value, 0), 16000);
ok(await correct(corrected.document_id, "12000"));
assert.deepEqual((await paid()).slice(0, 5), [5000, 5000, 5000, 4000, 0]);
console.log("ok: a corrected receipt is spread again");

// An unpaid bill inside the plan is cancelled by the move; a part-paid one keeps exactly its money.
const issue = async (id: string) => rpc("sales_issue_invoice", executive, { p_instalment_id: id, p_version: await version(sale), p_due_date: "2026-12-31", p_request_id: randomUUID() });
refused(await issue((await downs())[0].id), "nothing_to_bill");
// Issued late, for the row that already took 4,000 of 5,000: the paper asks for the 1,000 left, and the money stays on the row.
const late = ok(await issue((await downs())[3].id));
const paper = async () => ok(await rpc("sales_document_detail", executive, { p_document_id: late.document_id })) as { payload: Record<string, string>; adjustments: { amount_cents: string }[] };
assert.deepEqual([(await paper()).payload.gross_cents, (await paper()).payload.received_cents, (await paper()).payload.net_cents], ["5000", "4000", "1000"]);
assert.equal(papers(), 1);
assert.deepEqual((await paid()).slice(0, 5), [5000, 5000, 5000, 4000, 0]);
refused(await issue((await downs())[3].id), "invoice_already_issued");
const fifth = (await downs())[4];
ok(await rpc("sales_issue_invoice", executive, { p_instalment_id: fifth.id, p_version: await version(sale), p_due_date: "2026-12-31", p_request_id: randomUUID() }));
refused(await change("merge", staff), "sales_permission_denied");
ok(await change("merge"));
assert.equal((await balance()).gross_cents, String(910000 + 41000));
assert.deepEqual((await paper()).adjustments.map(item => item.amount_cents), ["-1000"]);
assert.deepEqual((await downs()).map(row => row.is_active), [true, true, true, true, ...Array(8).fill(false)]);
assert.deepEqual((await downs()).slice(3, 6).map(row => [row.gross_cents, row.merged_cents, row.balance?.outstanding_cents ?? null]), [["4000", "1000", "0"], ["5000", "5000", null], ["5000", "5000", null]]);
assert.equal(total(), "1000000");
assert.equal(price(), "1000000");
assert.equal(sql(`select detail->>'amount_cents'||','||(detail->>'count')||','||(actor_id='${executive.id}') from private.sales_events where case_id='${sale}' and action='downpayment.merge'`), "41000,9,true");
refused(await change("merge"), "no_unpaid_down_payment");
refused(await prepare("100"), "payment_exceeds_down_plan");
refused(await rpc("sales_add_down_payment", executive, { p_case_id: sale, p_version: await version(sale), p_amount_cents: "1000", p_request_id: randomUUID() }), "balance_already_billed");

// The transfer-day paper counts the same house money before and after the move, and setting it does not block going back.
const settle = async () => ok(await rpc("sales_set_transfer_amount", executive, { p_case_id: sale, p_version: await version(sale), p_transfer_fee_cents: "3000", p_meter_cents: "", p_freebies_difference_cents: "0",
  p_note: "", p_request_id: randomUUID() })).document_id;
const outstanding = (id: unknown) => sql(`select payload->>'house_outstanding_cents' from private.sales_documents where id='${id}'`);
assert.equal(outstanding(await settle()), "971000"); // contract-day money is unpaid too
ok(await change("restore"));
assert.equal(outstanding(await settle()), "971000"); // contract-day money is unpaid too
assert.equal((await balance()).gross_cents, "910000");
assert.ok((await downs()).every(row => row.is_active && row.gross_cents === "5000" && row.merged_cents === null));
assert.equal((await downs())[3].balance?.outstanding_cents, "1000");
assert.equal(total(), "1000000");
refused(await change("restore"), "down_plan_unavailable");
await receive("1500");
assert.deepEqual((await paid()).slice(3, 6), [5000, 500, 0]);
console.log("ok: unpaid down payments move into the balance and back; the price stays");

// Lowering a receipt after the move leaves a debt on the plan; moving again and going back still adds up.
ok(await change("merge"));
const last = sql(`select document_id from private.sales_receipts r join private.sales_payments p on p.id=r.payment_id where r.case_id='${sale}' and r.is_active and p.amount_cents=1500`);
ok(await correct(last, "1000"));
ok(await change("merge"));
assert.equal(total(), "1000000");
ok(await change("restore"));
assert.ok((await downs()).every(row => row.is_active && row.gross_cents === "5000"));
assert.equal((await balance()).gross_cents, "910000");
assert.equal(total(), "1000000");

// Billing the balance closes both directions.
ok(await change("merge"));
ok(await rpc("sales_issue_invoice", executive, { p_instalment_id: (await balance()).id, p_version: await version(sale), p_due_date: "2026-12-31", p_request_id: randomUUID() }));
refused(await change("restore"), "balance_already_billed");
refused(await change("merge"), "balance_already_billed");
console.log("ok: a second move adds up, and a billed balance locks the plan");

// A closed sale: a corrected down payment is owed again and can be received. The status is set directly: only the money rule is under test.
sql(`update private.sales_cases set status='completed' where id='${sale}'`);
const closing = sql(`select document_id from private.sales_receipts r join private.sales_payments p on p.id=r.payment_id where r.case_id='${sale}' and r.is_active and p.amount_cents=12000`);
ok(await correct(closing, "11000"));
await receive("1000");
assert.equal((await downs()).filter(row => row.balance && row.balance.outstanding_cents !== "0").length, 0);
console.log("ok: a closed sale can still have a down payment corrected and the rest received");
