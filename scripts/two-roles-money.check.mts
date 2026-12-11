import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { localEnvironment } from "./dev-local.mjs";

// ADR 0080 money rules over real PostgREST with each actor's JWT. Synthetic fixtures, local stack only, no app needed.
// A default Staff (stored role `sale`, no per-person rows) does the money work on someone else's Lead; the Executive-held
// actions (refund.approve, receipt.cancel, contract.amend) are refused with sales_permission_denied until an Executive grants them.
// Not the repair of sales-money.check.mts (separate design-fee rule): this file covers only the permission-sensitive money rules.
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
  const email = `rolesmoney_${name}@staff.taraville.invalid`;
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
const staff = await actor("staff", "sale"); // does the money work
const checker = await actor("checker", "sale"); // a second default Staff
type Actor = typeof staff;
async function rpc(name: string, user: Actor, payload: Record<string, unknown> = {}) {
  const response = await fetch(`${local.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/rpc/${name}`, { method: "POST", headers: {
    apikey: local.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, "Content-Type": "application/json", Authorization: `Bearer ${user.token}` },
    body: JSON.stringify(payload), signal: AbortSignal.timeout(15000) });
  return { status: response.status, body: await response.json() as Record<string, unknown> };
}
type Result = Awaited<ReturnType<typeof rpc>>;
const ok = (result: Result) => { assert.equal(result.status, 200, JSON.stringify(result.body)); return result.body; };
const refused = (result: Result, message: string, label: string) => {
  assert.equal(result.status, 403, `${label}: ${JSON.stringify(result.body)}`);
  assert.equal(result.body.message, message, label);
};
const denied = (result: Result, label: string) => refused(result, "sales_permission_denied", label);
const grant = async (user: Actor, action: string, enabled = true) => ok(await rpc("sales_set_capability", executive, {
  p_staff_id: user.id, p_action: action, p_enabled: enabled, p_scope: "all", p_request_id: randomUUID() }));
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jS1sAAAAASUVORK5CYII=", "base64");
const upload = (user: Actor, path: string) => fetch(`${local.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/sales-evidence/${path}`, { method: "POST",
  headers: { apikey: local.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${user.token}`, "Content-Type": "image/png", "x-upsert": "false" },
  body: new Uint8Array(png).buffer });

// ---- Fixture: a Taraville Lead owned by the Executive, a plot, an issuer in test mode. Staff opens the case on someone else's Lead.
const tvLead = randomUUID(), development = randomUUID(), unit = randomUUID();
sql(`insert into public.leads(id,brand,first_name,last_name,phone,owner_id,created_by,create_request_id,create_payload_hash,privacy_mode)
values('${tvLead}','TARAVILLE','Synthetic Roles','Money','0000000000','${executive.id}','${executive.id}','${randomUUID()}',repeat('0',64),'synthetic');
insert into private.sales_developments(id,name,created_by) values('${development}','Synthetic roles development','${executive.id}');
insert into private.sales_units(id,development_id,code,list_price_cents,created_by) values('${unit}','${development}','R1',1000000,'${executive.id}')`);
const issuerVersion = Number(sql("select coalesce((select version from private.sales_issuers where brand='TARAVILLE'),0)"));
ok(await rpc("sales_save_issuer", executive, { p_brand: "TARAVILLE", p_version: issuerVersion, p_request_id: randomUUID(),
  p_input: { legal_name: "SYNTHETIC DEV ISSUER", address: "Local testing only", is_synthetic: true } }));
sql("update private.sales_issuers set is_synthetic=true where brand='TARAVILLE'");
const caseVersion = async (id: unknown) => Number(ok(await rpc("sales_case_detail", staff, { p_case_id: id })).version);

const made = ok(await rpc("sales_create_case", staff, { p_lead_id: tvLead, p_project_id: null, p_unit_id: unit, p_customer_id: null, p_request_id: randomUUID() }));
const draftSummary = ok(await rpc("sales_save_booking_summary", staff, { p_case_id: made.id, p_version: made.version, p_request_id: randomUUID(),
  p_input: { payment_method: "loan", booking_cents: "10000", contract_cents: "20000", down_cents: "120000", conditions: "Synthetic conditions", freebies: "Synthetic extras",
    mortgage_cents: "900001", booking_date: "2026-11-11", contract_date: "2026-11-12" } }));
const summary = ok(await rpc("sales_confirm_reservation", staff, { p_case_id: made.id, p_version: draftSummary.version, p_request_id: randomUUID(),
  p_summary_id: draftSummary.document_id, p_has_id_card: true, p_has_house_registration: true }));
console.log("ok: a default Staff opens, reserves and prepares a booking on another person's Lead");

// ---- Money rules. Each Staff call below runs with no per-person row, so it also proves the default covers the work.
const payment = { kind: "booking", amount_cents: "10000", method: "cash", paid_date: "2026-11-11", payer_name: "Synthetic payer", description: "Synthetic booking" };
const prepare = (input: Record<string, unknown>, version: number) => rpc("sales_prepare_payment", staff, { p_case_id: made.id, p_version: version, p_input: input, p_request_id: randomUUID() });
// Overpayment is refused: the booking is agreed at 10 000 in the summary.
let result = await prepare({ ...payment, amount_cents: "10001" }, summary.version as number);
assert.equal(result.status, 400, JSON.stringify(result.body));
assert.equal(result.body.message, "payment_exceeds_agreed_total", "overpayment");
// A transfer needs actual private evidence.
result = await prepare({ ...payment, method: "transfer" }, summary.version as number);
assert.equal(result.status, 400, JSON.stringify(result.body));
assert.equal(result.body.message, "evidence_required", "transfer without proof");
// A cash booking at the agreed amount works, and the same Staff confirms the money.
const prepared = ok(await prepare(payment, summary.version as number));
const received = ok(await rpc("sales_confirm_payment", staff, { p_payment_request_id: prepared.payment_request_id, p_version: prepared.version,
  p_funds_confirmed: true, p_request_id: randomUUID() }));
assert.ok(received.document_id && received.payment_id, "a real receipt and payment exist");
console.log("ok: overpayment refused, transfer needs proof, default Staff confirmed a real receipt");

// ---- Refund: a request is real; Staff cannot approve; a requester cannot approve their own request even when granted.
const refund = ok(await rpc("sales_request_refund", staff, { p_root_payment_id: received.payment_id, p_version: await caseVersion(made.id),
  p_amount_cents: "1000", p_reason: "Synthetic refund request", p_request_id: randomUUID() }));
const decide = (user: Actor, version: number) => rpc("sales_decide_refund", user, { p_refund_id: refund.refund_id, p_version: version,
  p_decision: "approved", p_note: "Synthetic decision", p_request_id: randomUUID() });
// refund.pay is a Staff default, so the money rules of paying a refund out are what stands between a request and cash leaving.
const refundProof = `${made.id}/refund/${randomUUID()}.png`;
assert.equal((await upload(staff, refundProof)).status, 200);
const payRefund = async (user: Actor) => rpc("sales_pay_refund", user, { p_refund_id: refund.refund_id, p_version: await caseVersion(made.id),
  p_method: "cash", p_paid_date: "2026-11-11", p_proof_path: refundProof, p_funds_confirmed: true, p_request_id: randomUUID() });
result = await payRefund(checker);
assert.equal(result.status, 400, JSON.stringify(result.body));
assert.equal(result.body.message, "approved_actual_refund_required", "a refund that is not approved cannot be paid");
result = await rpc("sales_request_refund", staff, { p_root_payment_id: received.payment_id, p_version: await caseVersion(made.id),
  p_amount_cents: "20000", p_reason: "Synthetic over-refund", p_request_id: randomUUID() });
assert.equal(result.status, 400, JSON.stringify(result.body));
assert.equal(result.body.message, "refund_exceeds_available_money", "a refund above the money received is refused (10 000 received)");
denied(await decide(checker, await caseVersion(made.id)), "default Staff cannot approve a refund");
await grant(staff, "refund.approve");
refused(await decide(staff, await caseVersion(made.id)), "independent_refund_approval_required", "a requester approves their own request");
await grant(staff, "refund.approve", false);
denied(await decide(staff, await caseVersion(made.id)), "the switched-off row closes it again");
ok(await decide(executive, await caseVersion(made.id))); // the Executive control
const payout = ok(await payRefund(checker)); // after the Executive approves, a default Staff pays it out (refund.pay)
assert.ok(payout.document_id, "a refund document exists");
console.log("ok: refund approval is Executive-held, self-approval refused even with the grant, pay needs an approval, over-refund refused, Staff pays after approval");

// ---- Correcting a receipt / a payment, and changing a signed plot: 403 for a default Staff; the grant opens the gate.
const receiptDoc = String(received.document_id);
const proofPath = `${made.id}/payment/${randomUUID()}.png`;
assert.equal((await upload(staff, proofPath)).status, 200);
const correctPayment = (user: Actor, version: number) => rpc("sales_correct_payment", user, { p_document_id: receiptDoc, p_version: version,
  p_amount_cents: "9000", p_reason: "Synthetic actual amount", p_evidence_path: proofPath, p_request_id: randomUUID() });
const changePlot = async (user: Actor) => rpc("sales_change_signed_plot", user, { p_case_id: made.id, p_version: await caseVersion(made.id), p_unit_id: unit,
  p_reason: "Synthetic plot change", p_agreement_text: "Synthetic addendum", p_evidence_path: proofPath, p_request_id: randomUUID() });
denied(await rpc("sales_correct_receipt", staff, { p_document_id: receiptDoc, p_version: await caseVersion(made.id), p_reason: "x", p_description: "x", p_request_id: randomUUID() }),
  "default Staff cannot correct a receipt");
denied(await correctPayment(staff, await caseVersion(made.id)), "default Staff cannot correct a payment");
denied(await changePlot(staff), "default Staff cannot change a signed plot");
await grant(staff, "receipt.cancel");
await grant(staff, "contract.amend");
const corrected = ok(await correctPayment(staff, await caseVersion(made.id))); // a granted Staff corrects the actual amount: a new receipt replaces the old
const fixed = ok(await rpc("sales_correct_receipt", staff, { p_document_id: String(corrected.document_id), p_version: await caseVersion(made.id), p_reason: "Synthetic wording fix",
  p_description: "Synthetic corrected description", p_request_id: randomUUID() }));
assert.ok(fixed.document_id, "a granted Staff replaces the receipt");
// the plot change passes the permission gate once granted; the case is not signed, so a business rule answers (never 403)
const plot = await changePlot(staff);
assert.notEqual(plot.status, 403, `a granted Staff passes the gate: ${JSON.stringify(plot.body)}`);
assert.ok([400, 409].includes(plot.status), `plot change answers with a business rule: ${plot.status} ${JSON.stringify(plot.body)}`);
console.log("ok: correct_receipt / correct_payment / change_signed_plot refused for default Staff, open after a grant");
for (const action of ["receipt.cancel", "contract.amend"]) await grant(staff, action, false);
console.log("PASS: two-roles money rules over HTTP");
