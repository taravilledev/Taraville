import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { localEnvironment } from "./dev-local.mjs";

// ADR 0087 phase 4 over real PostgREST with staff JWTs: one-step cancellation with refund all / no refund, plot released, refund flow unchanged.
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
  const email = `tvcancel_${name}@staff.taraville.invalid`;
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
insert into private.sales_developments(id,name,created_by) values('${development}','Synthetic cancel ${development.slice(0, 8)}','${executive.id}');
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
const contracts = (id: unknown) => sql(`select string_agg(state, ',' order by revision) from private.sales_documents where case_id='${id}' and kind='booking'`);
const held = (id: unknown) => sql(`select count(*) from private.sales_reservations where case_id='${id}' and released_at is null`);
const detail = async (id: unknown) => ok(await rpc("sales_reservation_detail", staff, { p_case_id: id }));


// A reserved sale with its booking money (10,000 cents) received.
const reservedWithMoney = async () => {
  const id = await open();
  ok(await reserve(id, ok(await summarise(id, { booking_cents: "10000", contract_cents: "20000", down_cents: "0" })).document_id));
  const prepared = ok(await rpc("sales_prepare_payment", staff, { p_case_id: id, p_version: await version(id), p_request_id: randomUUID(),
    p_input: { kind: "booking", amount_cents: "10000", method: "cash", paid_date: "2026-11-11", payer_name: "Synthetic payer", description: "Synthetic booking" } }));
  ok(await rpc("sales_confirm_payment", staff, { p_payment_request_id: prepared.payment_request_id, p_version: await version(id), p_funds_confirmed: true, p_request_id: randomUUID() }));
  return id;
};
const proof = async (id: unknown) => { const path = `${id}/agreement/${randomUUID()}.png`; assert.equal((await upload(executive, path)).status, 200); return path; };
const cancel = async (id: unknown, refund: boolean | null, retained = "0") => rpc("sales_close_case", executive, { p_case_id: id, p_version: await version(id),
  p_retained_cents: retained, p_reason: "Synthetic cancel", p_agreement_text: "Synthetic cancel", p_evidence_path: await proof(id), p_request_id: randomUUID(),
  ...(refund === null ? {} : { p_refund: refund }) });
const closeout = async (id: unknown) => ok(await rpc("sales_closeout_detail", executive, { p_case_id: id })) as Record<string, string>;

// No refund: the company keeps everything received; the plot is free for the next customer at once.
const first = await reservedWithMoney();
ok(await cancel(first, false));
assert.equal(held(first), "0");
assert.deepEqual([(await closeout(first)).retained_cents, (await closeout(first)).refund_due_cents], ["10000", "0"]);
const second = await open();
ok(await reserve(second, ok(await summarise(second)).document_id));
console.log("ok: one cancel with no refund releases the plot and it can be reserved again");

// Refund all: nothing retained; the refund is then requested, approved and paid as before.
ok(await rpc("sales_close_case", executive, { p_case_id: second, p_version: await version(second), p_retained_cents: "0", p_reason: "Synthetic cancel",
  p_agreement_text: "Synthetic cancel", p_evidence_path: await proof(second), p_request_id: randomUUID(), p_refund: true }));
const third = await reservedWithMoney();
ok(await cancel(third, true));
assert.deepEqual([(await closeout(third)).retained_cents, (await closeout(third)).refund_due_cents], ["0", "10000"]);
const root = sql(`select id from private.sales_payments where case_id='${third}' and voided_at is null`);
const asked = ok(await rpc("sales_request_refund", staff, { p_root_payment_id: root, p_version: await version(third), p_amount_cents: "10000",
  p_reason: "Synthetic cancel refund", p_request_id: randomUUID() }));
const approved = ok(await rpc("sales_decide_refund", executive, { p_refund_id: asked.refund_id, p_version: asked.version, p_decision: "approved",
  p_note: "Synthetic approval", p_request_id: randomUUID() }));
const refundProof = `${third}/refund/${randomUUID()}.png`;
assert.equal((await upload(staff, refundProof)).status, 200);
ok(await rpc("sales_pay_refund", staff, { p_refund_id: asked.refund_id, p_version: approved.version, p_method: "transfer", p_paid_date: "2026-11-12",
  p_proof_path: refundProof, p_funds_confirmed: true, p_request_id: randomUUID() }));
assert.equal(sql(`select coalesce(sum(amount_cents),0) from private.sales_payouts where case_id='${third}'`), "10000");
console.log("ok: refund all leaves the full amount to refund, and request, approve and pay work after the cancel");

// A partial refund still takes an amount; a recorded transfer date blocks the cancel.
const fourth = await reservedWithMoney();
const proofPath = await proof(fourth);
sql(`update private.sales_cases set transfer_date='2026-11-12' where id='${fourth}'`);
refused(await rpc("sales_close_case", executive, { p_case_id: fourth, p_version: await version(fourth), p_retained_cents: "4000", p_reason: "Synthetic cancel",
  p_agreement_text: "Synthetic cancel", p_evidence_path: proofPath, p_request_id: randomUUID() }), "transfer_already_recorded");
const change = { p_case_id: fourth, p_version: await version(fourth), p_reason: "Synthetic change", p_agreement_text: "Synthetic change", p_evidence_path: proofPath };
refused(await rpc("sales_change_signed_plot", executive, { ...change, p_unit_id: randomUUID(), p_request_id: randomUUID() }), "transfer_already_recorded");
refused(await rpc("sales_amend_contract", executive, { ...change, p_rows: [], p_work_changed: false, p_request_id: randomUUID() }), "transfer_already_recorded");
sql(`update private.sales_cases set transfer_date=null where id='${fourth}'`);
ok(await cancel(fourth, null, "4000"));
assert.equal((await closeout(fourth)).refund_due_cents, "6000");
console.log("ok: a partial refund keeps its amount; a recorded transfer date cannot be cancelled, amended or moved to another plot");
console.log("PASS: Taraville cancellation over HTTP");
