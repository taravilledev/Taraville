import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { localEnvironment } from "./dev-local.mjs";
// @ts-expect-error Node runs this check directly.
import { printedPaper } from "./taraville-contract-paper.mts";

// ADR 0087 phase 3 over real PostgREST with staff JWTs: finished house, added down payment, transfer-day amount.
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
  const email = `tvtransfer_${name}@staff.taraville.invalid`;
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
const contracts = (id: unknown) => sql(`select string_agg(state, ',' order by revision) from private.sales_documents where case_id='${id}' and kind='booking'`);
const held = (id: unknown) => sql(`select count(*) from private.sales_reservations where case_id='${id}' and released_at is null`);
const detail = async (id: unknown) => ok(await rpc("sales_reservation_detail", staff, { p_case_id: id }));


// A signed sale: booking 10,000 paid, contract-day 20,000, no down payments, balance 970,000 (cents).
const sale = await open();
const summary = ok(await summarise(sale, { booking_cents: "10000", contract_cents: "20000", down_cents: "0" })).document_id;
ok(await reserve(sale, summary));
const prepared = ok(await rpc("sales_prepare_payment", staff, { p_case_id: sale, p_version: await version(sale), p_request_id: randomUUID(),
  p_input: { kind: "booking", amount_cents: "10000", method: "cash", paid_date: "2026-11-11", payer_name: "Synthetic payer", description: "Synthetic booking" } }));
ok(await rpc("sales_confirm_payment", staff, { p_payment_request_id: prepared.payment_request_id, p_version: await version(sale), p_funds_confirmed: true, p_request_id: randomUUID() }));
const proof = `${sale}/agreement/${randomUUID()}.png`;
assert.equal((await upload(staff, proof)).status, 200);
ok(await rpc("sales_save_property_contract_form", executive, { p_case_id: sale, p_version: await version(sale), p_request_id: randomUUID(), ...printedPaper() }));
ok(await rpc("sales_sign_property_contract", executive, { p_case_id: sale, p_version: await version(sale), p_summary_id: summary, p_down_count: 0,
  p_evidence_path: proof, p_request_id: randomUUID() }));
type Row = { label: string; gross_cents: string; credit_cents: string; charge_kind: string; is_active: boolean };
const rows = async () => (ok(await rpc("sales_agreement_detail", staff, { p_case_id: sale })).instalments as Row[]).filter(row => row.is_active)
  .map(row => `${row.label}:${row.gross_cents}:${row.charge_kind}`);
const price = () => sql(`select net_price_cents from private.sales_cases where id='${sale}'`);

// Decision 3: no transfer or handover while the house is not finished.
const handover = async () => rpc("sales_record_handover", executive, { p_case_id: sale, p_version: await version(sale), p_transfer_date: "2026-11-12",
  p_handover_date: null, p_request_id: randomUUID() });
refused(await handover(), "house_not_finished");

// A down payment comes out of the balance; the price stays.
const addDown = async (amount: string) => rpc("sales_add_down_payment", executive, { p_case_id: sale, p_version: await version(sale), p_amount_cents: amount, p_request_id: randomUUID() });
refused(await addDown("970000"), "invalid_down_payment");
refused(await addDown("0"), "invalid_down_payment");
ok(await addDown("100000"));
assert.deepEqual(await rows(), ["เงินจอง:10000:house", "วันทำสัญญา:20000:house", "เงินดาวน์งวด 1:100000:house", "ยอดคงเหลือ:870000:house"]);
assert.equal(price(), "1000000");

// Transfer day: fee and meters are their own rows; a negative freebies difference lowers the balance and the price.
const transfer = async (fee: string, meter: string, difference: string, loanFees: Record<string, string> = {}) => rpc("sales_set_transfer_amount", executive, { p_case_id: sale, p_version: await version(sale),
  p_transfer_fee_cents: fee, p_meter_cents: meter, p_freebies_difference_cents: difference, p_note: "Synthetic", p_request_id: randomUUID(), ...loanFees });
refused(await transfer("30000", "10000", "-870001"), "invalid_transfer_amount");
refused(await transfer("30000", "10000", "1.5"), "invalid_transfer_amount");
const first = ok(await transfer("30000", "10000", "-5000")).document_id;
assert.deepEqual(await rows(), ["เงินจอง:10000:house", "วันทำสัญญา:20000:house", "เงินดาวน์งวด 1:100000:house", "ยอดคงเหลือ:865000:house",
  "ค่าโอนกรรมสิทธิ์:30000:transfer", "ค่ามิเตอร์น้ำและไฟฟ้า:10000:transfer"]);
assert.equal(price(), "995000");
// Due = unpaid house rows (20,000 + 100,000 + 865,000; the booking is credited) + 40,000.
assert.equal(sql(`select payload->>'total_due_cents' from private.sales_documents where id='${first}'`), "1025000");
// The printed summary names the plot and the contract as issued.
assert.equal(sql(`select (d.payload->>'development'=v.name and d.payload->>'plot'=u.code and d.payload->>'contract_number'=k.number)::text
  from private.sales_documents d join private.sales_cases c on c.id=d.case_id join private.sales_units u on u.id=c.unit_id
  join private.sales_developments v on v.id=u.development_id join private.sales_documents k on k.case_id=c.id and k.kind='contract'
  where d.id='${first}'`), "true");
// Set again: the previous one is undone (positive difference, no meters).
const second = ok(await transfer("30000", "", "2000")).document_id;
assert.deepEqual((await rows()).slice(3), ["ยอดคงเหลือ:872000:house", "ค่าโอนกรรมสิทธิ์:30000:transfer"]);
assert.equal(price(), "1002000");
assert.equal(sql(`select string_agg(state, ',' order by revision) from private.sales_documents where case_id='${sale}' and kind='settlement'`), "cancelled,issued");
assert.equal(sql(`select payload->>'total_due_cents' from private.sales_documents where id='${second}'`), "1022000");
// Mortgage and appraisal fees are charged on top; the house price stays. Setting it again without them removes both rows.
refused(await transfer("30000", "10000", "0", { p_mortgage_fee_cents: "-1" }), "invalid_money");
const loan = ok(await transfer("30000", "10000", "0", { p_mortgage_fee_cents: "35400", p_appraisal_cents: "3500" })).document_id;
assert.deepEqual((await rows()).slice(4), ["ค่าโอนกรรมสิทธิ์:30000:transfer", "ค่ามิเตอร์น้ำและไฟฟ้า:10000:transfer", "ค่าจดจำนอง:35400:transfer", "ค่าประเมิน:3500:transfer"]);
assert.equal(price(), "1000000");
assert.equal(sql(`select payload->>'total_due_cents' from private.sales_documents where id='${loan}'`), "1068900");
// The over-loan tax is charged as entered (Staff may type over 4.3%); the excess itself is only recorded and the house price stays.
refused(await transfer("30000", "10000", "0", { p_over_loan_tax_cents: "-1" }), "invalid_money");
const taxed = ok(await transfer("30000", "10000", "0", { p_mortgage_fee_cents: "35400", p_appraisal_cents: "3500", p_over_loan_cents: "240000", p_over_loan_tax_cents: "10320" })).document_id;
assert.deepEqual((await rows()).slice(7), ["ค่าประเมิน:3500:transfer", "ภาษีส่วนต่าง:10320:transfer"]);
assert.equal(price(), "1000000");
assert.equal(sql(`select concat_ws(',',payload->>'total_due_cents',payload->>'over_loan_cents',payload->>'over_loan_tax_cents') from private.sales_documents where id='${taxed}'`), "1079220,240000,10320");
// No difference at all; setting it again without the tax removes its row.
ok(await transfer("30000", "10000", "0"));
assert.deepEqual((await rows()).slice(4), ["ค่าโอนกรรมสิทธิ์:30000:transfer", "ค่ามิเตอร์น้ำและไฟฟ้า:10000:transfer"]);
assert.equal(price(), "1000000");
refused(await addDown("1000"), "balance_already_billed");
assert.equal((ok(await rpc("sales_agreement_detail", staff, { p_case_id: sale })) as { is_settled: boolean }).is_settled, false);
// Money paid on the transfer fee row is not house money on the dashboard.
const received = async () => (ok(await rpc("sales_dashboard_overview", executive, { p_brand: "TARAVILLE" })) as { received: string }).received;
const before = BigInt(await received());
const feeRow = (ok(await rpc("sales_agreement_detail", staff, { p_case_id: sale })).instalments as (Row & { id: string })[])
  .find(row => row.is_active && row.label === "ค่าโอนกรรมสิทธิ์")!;
const feeBill = ok(await rpc("sales_issue_invoice", executive, { p_instalment_id: feeRow.id, p_version: await version(sale), p_due_date: "2026-11-30", p_request_id: randomUUID() }));
const feePaid = ok(await rpc("sales_prepare_payment", staff, { p_case_id: sale, p_version: await version(sale), p_request_id: randomUUID(),
  p_input: { kind: "instalment", invoice_id: feeBill.invoice_id, amount_cents: "30000", method: "cash", paid_date: "2026-11-12", payer_name: "Synthetic payer", description: "Synthetic fee" } }));
ok(await rpc("sales_confirm_payment", staff, { p_payment_request_id: feePaid.payment_request_id, p_version: await version(sale), p_funds_confirmed: true, p_request_id: randomUUID() }));
assert.equal(BigInt(await received()), before);
refused(await transfer("30000", "10000", "0"), "balance_already_billed");
// Money for the transfer charges leaves the statement right.
const statement = sql(`select id from private.sales_documents where case_id='${sale}' and kind='settlement' and state='issued'`);
const isOutdated = async () => {
  const onPaper = (ok(await rpc("sales_document_detail", staff, { p_document_id: statement })) as { is_outdated: boolean }).is_outdated;
  assert.equal((ok(await rpc("sales_financial_detail", staff, { p_case_id: sale })) as { settlement_outdated: boolean }).settlement_outdated, onPaper, "The case page and the paper agree");
  return onPaper;
};
assert.equal(await isOutdated(), false);
console.log("ok: down payment from the balance; transfer-day amount with negative, positive and zero difference; set again undoes the last");

// Marking the plot finished allows the transfer date; the catalog form can leave the flag out and keep it.
const unitRow = () => sql(`select version||','||is_finished from private.sales_units where id='${unit}'`);
const saveUnit = async (finished: boolean | undefined) => rpc("sales_save_unit", executive, { p_id: unit, p_expected_version: Number(unitRow().split(",")[0]),
  p_development_id: development, p_code: "R1", p_details: {}, p_list_price_cents: "1000000", p_is_active: true, p_house_model_id: null, p_request_id: randomUUID(),
  ...(finished === undefined ? {} : { p_is_finished: finished }) });
ok(await saveUnit(true));
ok(await saveUnit(undefined));
assert.equal(unitRow().split(",")[1], "true");
ok(await handover());
refused(await transfer("30000", "10000", "0"), "transfer_amount_unavailable");
console.log("ok: an unfinished house blocks the transfer date until the plot is marked finished");

// Closing the project needs the handover date and every row paid, the transfer rows included.
type Live = Row & { id: string; position: number; invoice_id: string | null; balance: { outstanding_cents: string } | null };
const live = async () => (ok(await rpc("sales_agreement_detail", staff, { p_case_id: sale })).instalments as Live[])
  .filter(row => row.is_active).sort((a, b) => a.position - b.position);
const complete = async () => rpc("sales_complete_case", executive, { p_case_id: sale, p_version: await version(sale), p_request_id: randomUUID() });
refused(await complete(), "case_not_completable");
ok(await rpc("sales_record_handover", executive, { p_case_id: sale, p_version: await version(sale), p_transfer_date: "2026-11-12",
  p_handover_date: "2026-11-13", p_request_id: randomUUID() }));
const pay = async (row: Live) => {
  if (!row.invoice_id) ok(await rpc("sales_issue_invoice", executive, { p_instalment_id: row.id, p_version: await version(sale), p_due_date: "2026-11-30", p_request_id: randomUUID() }));
  const billed = (await live()).find(item => item.id === row.id)!;
  if (billed.balance!.outstanding_cents === "0") return;
  const prepared = ok(await rpc("sales_prepare_payment", staff, { p_case_id: sale, p_version: await version(sale), p_request_id: randomUUID(),
    p_input: { kind: "instalment", invoice_id: billed.invoice_id, amount_cents: billed.balance!.outstanding_cents, method: "cash", paid_date: "2026-11-13",
      payer_name: "Synthetic payer", description: "Synthetic instalment" } }));
  ok(await rpc("sales_confirm_payment", staff, { p_payment_request_id: prepared.payment_request_id, p_version: await version(sale), p_funds_confirmed: true, p_request_id: randomUUID() }));
};
// Booking money already has its receipt: its row is paid without an invoice, and the next step is not billing it.
const booking = (await live()).find(row => row.label === "เงินจอง")!;
assert.equal(booking.invoice_id, null); assert.equal(booking.balance?.outstanding_cents, "0");
assert.equal((await live()).find(row => row.label === "วันทำสัญญา")!.balance, null, "A row the customer still owes needs an invoice");
// The statement asked for the balance, so paying it changes nothing; paying an earlier instalment makes its figure old.
await pay((await live()).find(row => row.label === "ยอดคงเหลือ")!);
assert.equal(await isOutdated(), false);
await pay((await live()).find(row => row.label === "วันทำสัญญา")!);
assert.equal(await isOutdated(), true);
for (const row of (await live()).filter(row => row.charge_kind === "house" && row.id !== booking.id)) await pay(row);
// A receipt names the house from the sale; a plot linked to a house plan keeps only the plan's code there, so the plan's name wins.
const receipt = sql(`select id from private.sales_documents where case_id='${sale}' and kind='receipt' order by created_at desc limit 1`);
const houseName = async () => {
  const onPaper = (ok(await rpc("sales_document_detail", staff, { p_document_id: receipt })) as { house_name: string | null }).house_name;
  assert.equal((ok(await rpc("sales_financial_detail", staff, { p_case_id: sale })) as { house_name: string | null }).house_name, onPaper, "The form and the paper agree");
  return onPaper;
};
assert.equal(await houseName(), null);
sql(`update private.sales_cases set details=details||'{"model":" บ้านเดี่ยวชั้นเดียว "}' where id='${sale}'`);
assert.equal(await houseName(), "บ้านเดี่ยวชั้นเดียว");
const plan = randomUUID();
sql(`insert into private.sales_house_models(id,brand,code,name,created_by) values('${plan}','TARAVILLE','T${plan.slice(0, 6)}','Synthetic บ้านเดี่ยว 2 ชั้น','${executive.id}');
  update private.sales_units set house_model_id='${plan}' where id='${unit}'`);
assert.equal(await houseName(), "Synthetic บ้านเดี่ยว 2 ชั้น");
// Every house row is paid, but the meter row is still open.
assert.ok((await live()).some(row => row.charge_kind === "transfer" && row.balance?.outstanding_cents !== "0"));
refused(await complete(), "case_not_completable");
for (const row of (await live()).filter(row => row.charge_kind === "transfer")) await pay(row);
assert.equal((ok(await rpc("sales_agreement_detail", staff, { p_case_id: sale })) as { is_settled: boolean }).is_settled, true);
assert.equal((await live()).find(row => row.id === booking.id)!.invoice_id, null, "Settled without a zero-baht invoice");
ok(await complete());
assert.equal(sql(`select status from private.sales_cases where id='${sale}'`), "completed");
console.log("ok: the project closes only once the handover date is in and every row, transfer rows included, is paid");
console.log("PASS: Taraville transfer day over HTTP");
