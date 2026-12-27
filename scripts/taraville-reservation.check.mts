import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { localEnvironment } from "./dev-local.mjs";

// ADR 0087 phase 1 over real PostgREST with staff JWTs: price summary -> reservation contract and plot hold -> sale contract guard.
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
  const email = `tvreserve_${name}@staff.taraville.invalid`;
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
insert into private.sales_developments(id,name,created_by) values('${development}','Synthetic reserve ${development.slice(0, 8)}','${executive.id}');
insert into private.sales_units(id,development_id,code,list_price_cents,created_by) values('${unit}','${development}','R1',1000000,'${executive.id}'),
  ('${spare}','${development}','R2',1200000,'${executive.id}')`);
const issuerVersion = Number(sql("select coalesce((select version from private.sales_issuers where brand='TARAVILLE'),0)"));
ok(await rpc("sales_save_issuer", executive, { p_brand: "TARAVILLE", p_version: issuerVersion, p_request_id: randomUUID(),
  p_input: { legal_name: "SYNTHETIC DEV ISSUER", address: "Local testing only", contract_text: "SYNTHETIC DEV PROPERTY CONTRACT", signer_name: "Synthetic Signer" } }));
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

// Summary: the payment method is required and a cash sale has no mortgage.
const first = await open(), second = await open();
refused(await summarise(first, { payment_method: undefined }), "payment_method_required");
refused(await summarise(first, { mortgage_cents: "100" }), "invalid_summary_terms");
// The printed summary shows the down payment as N instalments: N needs a down payment and must be 1-99.
for (const bad of [{ down_count: "3" }, { down_cents: "300000", down_count: "0" }, { down_cents: "300000", down_count: "100" }, { down_cents: "300000", down_count: "x" }])
  refused(await summarise(first, bad), "invalid_summary_terms");
const counted = ok(await summarise(first, { down_cents: "300000", down_count: "12" })).document_id;
assert.equal(sql(`select payload->>'down_count' from private.sales_documents where id='${counted}'`), "12");
assert.ok(sql(`select payload ? 'house' from private.sales_documents where id='${counted}'`) === "t");
console.log("ok: the summary keeps the down-payment instalment count and the house model");
// ADR 0088: contract facts. The customer snapshot takes an ID number, a birth date and a split address; bad values are refused.
const saveCustomer = async (id: unknown, extra: Record<string, unknown>) => rpc("sales_save_case", staff, { p_case_id: id, p_expected_version: await version(id),
  p_request_id: randomUUID(), p_input: { list_price_cents: "1000000", promotion_price_cents: null, discount_cents: "0", details: {},
    customer_snapshot: { full_name: "Synthetic Reserve Check", phone: "", address: "", nickname: "", salesperson: "", ...extra } } });
for (const bad of [{ id_card_no: "123" }, { birth_date: "2026-02-30" }, { birth_date: "2999-01-01" }, { address_parts: { street: "x" } }, { address_parts: { moo: 4 } }])
  refused(await saveCustomer(first, bad), "invalid_customer_snapshot");
const parts = { house_no: "9/1", moo: "4", soi: "", road: "Synthetic Rd", subdistrict: "Synthetic", district: "Synthetic", province: "Synthetic" };
for (const id of [first, second]) ok(await saveCustomer(id, { id_card_no: "1234567890123", birth_date: "1985-03-02", address_parts: parts }));
// The project keeps its location and land price per square wah; unknown location keys are refused.
const saveProject = (location: Record<string, unknown>) => rpc("sales_save_development", executive, { p_id: development,
  p_expected_version: Number(sql(`select version from private.sales_developments where id='${development}'`)), p_name: `Synthetic reserve ${development.slice(0, 8)}`,
  p_address: "", p_location: location, p_land_price_per_wah_cents: "1500000", p_is_active: true, p_request_id: randomUUID() });
refused(await saveProject({ village: "x" }), "invalid_development_location");
ok(await saveProject({ road: "Project Rd", subdistrict: "Synthetic", district: "Synthetic", province: "Synthetic" }));
sql(`update private.sales_units set details = details || '{"deed_no":"D-1","house_no":"88/1","moo":"2","land_area":"50"}' where id in ('${unit}','${spare}')`);
console.log("ok: the customer, project and plot keep the reservation contract facts");
// Reserving needs a summary of this case, a booking amount and both papers; a refusal leaves no contract and no hold.
refused(await reserve(first, randomUUID()), "current_summary_required");
const noAmount = ok(await summarise(first, { booking_cents: null })).document_id;
refused(await reserve(first, noAmount), "booking_amount_required");
const summary = ok(await summarise(first, { payment_method: "loan", mortgage_cents: "900000" })).document_id;
refused(await reserve(first, noAmount), "current_summary_required");
for (const missing of ["p_has_id_card", "p_has_house_registration"]) for (const value of [false, null])
  refused(await reserve(first, summary, { [missing]: value }), "customer_documents_required");
assert.deepEqual([contracts(first), held(first)], ["", "0"]);
console.log("ok: no reservation without the current summary, a booking amount and both papers");
// ADR 0096: both papers can be read before they are issued. They show what they would print now, say what to redo first, and issue nothing.
type BookingPaper = { facts: Record<string, unknown>; needs: string | null; summary_id: string | null; summary: Record<string, unknown> & { details: Record<string, string> }; property: Record<string, unknown> };
const bookingPaper = async (id: unknown) => ok(await rpc("sales_booking_contract_preview", staff, { p_case_id: id })) as BookingPaper;
const untouched = await bookingPaper(second);
assert.deepEqual([untouched.needs, untouched.summary, untouched.facts.plot, untouched.facts.total_cents], ["summary", null, "R1", "1000000"], "the facts of a summary are there before the first one");
const drafted = await bookingPaper(first);
assert.deepEqual([drafted.needs, drafted.summary_id, drafted.property.deed_no], [null, summary, "D-1"]);
assert.deepEqual(drafted.facts, Object.fromEntries(Object.keys(drafted.facts).map(key => [key, drafted.summary[key]])), "a saved summary keeps exactly these facts");
for (const [change, undo, shown] of [["details=details||'{\"model\":\"Synthetic model\"}'", "details=details-'model'", (now: BookingPaper) => now.summary.details.model === "Synthetic model"],
  ["list_price_cents=1100000", "list_price_cents=1000000", (now: BookingPaper) => now.summary.total_cents === "1100000"]] as const) {
  sql(`update private.sales_cases set ${change} where id='${first}'`);
  const now = await bookingPaper(first);
  assert.deepEqual([now.needs, now.summary_id, shown(now)], ["summary", null, true]);
  sql(`update private.sales_cases set ${undo} where id='${first}'`);
}
assert.deepEqual([(await bookingPaper(first)).needs, contracts(first), held(first)], [null, "", "0"]);
console.log("ok: the reservation contract is read before it is issued, and says when the summary is out of date");

// Two staff, one plot: exactly one wins, and the loser gets no contract number.
const rival = ok(await summarise(second)).document_id;
const firstVersion = await version(first), secondVersion = await version(second);
const race = await Promise.all([reserve(first, summary, { p_version: firstVersion }), reserve(second, rival, { p_version: secondVersion })]);
assert.deepEqual(race.map(item => item.status).sort(), [200, 409]);
const [winner, loser] = race[0].status === 200 ? [first, second] : [second, first];
assert.deepEqual([contracts(winner), held(winner), contracts(loser), held(loser)], ["issued", "1", "", "0"]);
assert.match(sql(`select number from private.sales_documents where case_id='${winner}' and kind='booking'`), /^TRV-B\d{2}-\d{4,}$/);
refused(await reserve(winner, (await detail(winner).then(item => item.summary as { id: string })).id), "reservation_unavailable");
assert.deepEqual([(await detail(winner)).is_taken, (await detail(loser)).is_taken], [false, true]);
console.log("ok: one reservation contract and one held plot");
// The issued contract keeps the facts it was printed with.
const issued = (path: string) => sql(`select ${path} from private.sales_documents where case_id='${winner}' and kind='booking' and state='issued'`);
assert.deepEqual([issued("payload#>>'{property,deed_no}'"), issued("payload#>>'{property,house_no}'"), issued("payload#>>'{property,location,road}'"),
  issued("payload#>>'{property,land_price_per_wah_cents}'"), issued("issuer_snapshot->>'signer_name'"), issued("customer_snapshot->>'id_card_no'"),
  issued("customer_snapshot#>>'{address_parts,house_no}'")], ["D-1", "88/1", "Project Rd", "1500000", "Synthetic Signer", "1234567890123", "9/1"]);
console.log("ok: the reservation contract keeps the plot, project, signer and customer facts");
const { has_id_card, has_house_registration, summary_number, property, ...printed } = JSON.parse(issued("payload"));
const same = await bookingPaper(winner);
assert.deepEqual([same.summary, same.property], [printed, property]);
assert.ok(has_id_card && has_house_registration && summary_number);
console.log("ok: the contract is issued with exactly what the preview showed");

// A new summary makes the contract out of date; the sale contract is refused until a new one replaces it.
const proof = `${winner}/agreement/${randomUUID()}.png`;
assert.equal((await upload(staff, proof)).status, 200);
const sign = async (document: unknown) => rpc("sales_sign_property_contract", executive, { p_case_id: winner, p_version: await version(winner), p_summary_id: document,
  p_down_count: 0, p_evidence_path: proof, p_request_id: randomUUID() });
const updated = ok(await summarise(winner, { booking_cents: "20000" })).document_id;
assert.equal((await detail(winner)).booking_contract_id, null);
refused(await sign(updated), "current_booking_contract_required");
ok(await reserve(winner, updated));
assert.deepEqual([contracts(winner), held(winner)], ["cancelled,issued", "1"]);
// So does a changed plot.
ok(await rpc("sales_change_reserved_unit", staff, { p_case_id: winner, p_version: await version(winner), p_unit_id: spare, p_price_cents: "1200000",
  p_reason: "Synthetic plot change", p_evidence_path: proof, p_request_id: randomUUID() }));
assert.equal((await detail(loser)).is_taken, false, "the plot is free again");
assert.deepEqual([(await detail(winner)).summary, (await detail(winner)).booking_contract_id], [null, null]);
refused(await sign(updated), "current_summary_required");
const moved = ok(await summarise(winner)).document_id;
refused(await sign(moved), "current_booking_contract_required");
ok(await reserve(winner, moved));
assert.deepEqual([contracts(winner), held(winner)], ["cancelled,cancelled,issued", "1"]);
// Phase 2: the booking money must be in, in full, before the sale contract.
const pay = async (amount: string) => {
  const prepared = ok(await rpc("sales_prepare_payment", staff, { p_case_id: winner, p_version: await version(winner), p_request_id: randomUUID(),
    p_input: { kind: "booking", amount_cents: amount, method: "cash", paid_date: "2026-11-11", payer_name: "Synthetic payer", description: "Synthetic booking" } }));
  return () => version(winner).then(current => rpc("sales_confirm_payment", staff, { p_payment_request_id: prepared.payment_request_id, p_version: current,
    p_funds_confirmed: true, p_request_id: randomUUID() }));
};
refused(await sign(moved), "full_booking_money_required");
ok(await (await pay("4000"))());
refused(await sign(moved), "full_booking_money_required");
assert.equal((await detail(winner)).booking_received_cents, "4000");
const confirmRest = await pay("6000");
refused(await sign(moved), "full_booking_money_required"); // prepared but not confirmed
ok(await confirmRest());
// ADR 0089: the paper to sign is printed from a preview of what signing will store.
type Facts = Record<string, string>;
const preview = ok(await rpc("sales_property_contract_preview", executive, { p_case_id: winner })) as Record<string, Facts>;
const currentSummary = (await detail(winner)).summary as Record<string, unknown>;
assert.deepEqual([preview.property.deed_no, preview.issuer.signer_name, preview.contract_text, preview.customer_snapshot.id_card_no, preview.summary.plot],
  ["D-1", "Synthetic Signer", "SYNTHETIC DEV PROPERTY CONTRACT", "1234567890123", currentSummary.plot]);
assert.ok("down_count" in currentSummary, "signing starts from the summary's instalment count");
// ADR 0093: the paper is filled in on screen. One save keeps the buyer on the case, the deed and house on the plot, and the rest with this contract.
const day = (offset: number) => sql(`select (now() at time zone 'Asia/Bangkok')::date + ${offset}`);
const unitNow = () => sql(`select version || ' ' || (details->>'deed_no') || ' ' || (details->>'land_area') from private.sales_units where id='${spare}'`);
type Paper = { customer?: Record<string, unknown>; plot?: Record<string, unknown>; form?: Record<string, unknown>; unit?: number; print?: boolean };
const plotFacts = { deed_no: "D-1", land_area: "50", house_no: "88/1", moo: "2" };
const fillPaper = async ({ customer, plot, form, unit: unitVersion, print = false }: Paper, user = staff) => rpc("sales_save_property_contract_form", user, { p_case_id: winner,
  p_version: await version(winner), p_unit_version: unitVersion ?? Number(unitNow().split(" ")[0]), p_request_id: randomUUID(),
  p_input: { print, customer: { full_name: "Synthetic Buyer", phone: "0800000000", id_card_no: "9876543210987", ...customer }, plot: { ...plotFacts, ...plot },
    form: { contract_date: day(-1), place: "Synthetic office", witness_1: "Synthetic Witness", ...form } } });
type Preview = { needs: string | null; form: Facts | null; customer_snapshot: Facts; property: Facts; summary: Facts; issuer: { address_parts: Facts };
  contract_text: string; printed: { is_stale: boolean; contract_text: string; issuer: Facts; property: Facts } | null };
const paper = async () => ok(await rpc("sales_property_contract_preview", staff, { p_case_id: winner })) as unknown as Preview;
assert.deepEqual([(await paper()).needs, (await paper()).form], [null, null], "ready to print, not filled in yet");
const before = unitNow();
for (const bad of [{ form: { extra: "x" } }, { form: { place: 4 } }, { form: { contract_date: "2569-12-23" } }, { form: { contract_date: "" } }, { plot: { land_area: "fifty" } }, { plot: { deed_no: null } }])
  refused(await fillPaper(bad), "invalid_contract_form");
refused(await fillPaper({ plot: { deed_no: "D-2" }, customer: { id_card_no: "123" } }), "invalid_customer_snapshot");
assert.deepEqual([unitNow(), (await paper()).form], [before, null], "a refused save changes neither the plot nor the contract");
refused(await fillPaper({ plot: { deed_no: "D-2" }, unit: 1000 }), "stale_unit");
sql(`insert into private.sales_capabilities(staff_id,action,scope,enabled,changed_by) values('${staff.id}','catalog.manage','all',false,'${executive.id}')`);
refused(await fillPaper({ plot: { deed_no: "D-2" } }), "sales_permission_denied");
ok(await fillPaper({}));
sql(`delete from private.sales_capabilities where staff_id='${staff.id}'`);
assert.equal(unitNow(), before, "an unchanged plot needs no catalog right and is not touched");
ok(await fillPaper({ plot: { deed_no: "D-2", land_area: "51.5" } }));
const filled = await paper();
assert.deepEqual([filled.customer_snapshot.full_name, filled.customer_snapshot.id_card_no, filled.property.deed_no, filled.property.land_area, filled.form?.place],
  ["Synthetic Buyer", "9876543210987", "D-2", "51.5", "Synthetic office"]);
assert.equal(sql(`select net_price_cents from private.sales_cases where id='${winner}'`), "1200000", "the price is untouched");
console.log("ok: the filled paper saves the buyer, the plot and the contract together or not at all");
// A changed price shows on the paper at once, then asks for a new summary, a new reservation contract and the rest of the booking money.
const reprice = async (price: string) => ok(await rpc("sales_save_case", staff, { p_case_id: winner, p_expected_version: await version(winner), p_request_id: randomUUID(),
  p_input: { list_price_cents: price, promotion_price_cents: null, discount_cents: "0", details: {}, customer_snapshot: filled.customer_snapshot } }));
await reprice("1300000");
const repriced = await paper();
assert.deepEqual([repriced.needs, repriced.summary.total_cents, repriced.summary.balance_cents], ["summary", "1300000", "1290000"]);
assert.equal(((await detail(winner)).last_summary as Facts).total_cents, "1200000", "the last summary fills in the next one");
const larger = ok(await summarise(winner, { booking_cents: "20000" })).document_id;
assert.equal((await paper()).needs, "booking");
ok(await reserve(winner, larger));
assert.equal((await paper()).needs, "money");
await reprice("1200000");
const final = ok(await summarise(winner)).document_id;
ok(await reserve(winner, final));
assert.equal((await paper()).needs, null);
console.log("ok: the paper says what to redo after a change");
// The company form splits the seller's address; a caller that does not send it keeps the saved one.
const seller = async (extra: Record<string, unknown>) => rpc("sales_save_issuer", executive, { p_brand: "TARAVILLE", p_request_id: randomUUID(),
  p_version: Number(sql("select version from private.sales_issuers where brand='TARAVILLE'")),
  p_input: { legal_name: "SYNTHETIC DEV ISSUER", address: "Local testing only", contract_text: "SYNTHETIC DEV PROPERTY CONTRACT", signer_name: "Synthetic Signer", ...extra } });
refused(await seller({ address_parts: { street: "x" } }), "invalid_issuer");
ok(await seller({ address_parts: { house_no: "99/9" } }));
ok(await seller({}));
assert.equal((await paper()).issuer.address_parts.house_no, "99/9");
sql("update private.sales_issuers set is_synthetic=true where brand='TARAVILLE'");
// The contract carries the date printed on it, and cannot be recorded before that day.
ok(await fillPaper({ form: { contract_date: day(1) }, print: true }));
refused(await sign(final), "contract_date_in_future");
// ADR 0101: what is stored is what was printed. A value of this sale changed after printing needs a new print; what every contract shares stays as printed.
sql(`update private.sales_cases set printed_contract=null where id='${winner}'`);
ok(await fillPaper({}));
assert.equal((await paper()).printed, null, "a save alone is not a print");
refused(await sign(final), "contract_print_required");
refused(await fillPaper({ print: "yes" as never }), "invalid_contract_form");
ok(await fillPaper({ print: true }));
for (const change of [{ plot: { deed_no: "D-3" } }, { customer: { full_name: "Someone Else" } }, { form: { place: "Elsewhere" } }]) {
  ok(await fillPaper(change));
  assert.equal((await paper()).printed?.is_stale, true, `${JSON.stringify(change)} is not on the printed paper`);
  refused(await sign(final), "contract_print_required");
}
ok(await fillPaper({}));
assert.equal((await paper()).printed?.is_stale, false, "the printed values are back");
ok(await seller({ legal_name: "EDITED AFTER PRINT", contract_text: "CLAUSE EDITED AFTER PRINT", address_parts: { house_no: "11/1" } }));
sql(`update private.sales_developments set location=location||'{"road":"Edited Rd"}' where id=(select development_id from private.sales_units where id='${spare}')`);
const kept = await paper();
assert.deepEqual([kept.contract_text, kept.printed?.contract_text, kept.printed?.issuer.legal_name, kept.printed?.is_stale],
  ["CLAUSE EDITED AFTER PRINT", "SYNTHETIC DEV PROPERTY CONTRACT", "SYNTHETIC DEV ISSUER", false]);
ok(await sign(final));
const signed = (path: string) => sql(`select ${path} from private.sales_documents where case_id='${winner}' and kind='contract' and state='signed'`);
assert.deepEqual([signed("payload#>>'{property,deed_no}'"), signed("payload#>>'{property,location,road}'"), signed("payload->>'contract_text'")],
  ["D-1", "Project Rd", "SYNTHETIC DEV PROPERTY CONTRACT"]);
assert.deepEqual([signed("document_date"), signed("payload#>>'{form,witness_1}'"), signed("payload#>>'{seller_address,house_no}'"), signed("customer_snapshot->>'full_name'")],
  [day(-1), "Synthetic Witness", "99/9", "Synthetic Buyer"]);
assert.equal(signed("issuer_snapshot->>'legal_name'"), "SYNTHETIC DEV ISSUER", "the company is the printed one");
console.log("ok: the stored contract is the printed one, whatever changed in the settings since");
refused(await fillPaper({}), "property_contract_unavailable");
refused(await rpc("sales_property_contract_preview", executive, { p_case_id: winner }), "property_contract_unavailable");
refused(await rpc("sales_booking_contract_preview", executive, { p_case_id: winner }), "reservation_unavailable");
console.log("ok: the sale contract waits for a current reservation contract and the full booking money");
console.log("ok: the sale contract prints from a preview and keeps the plot facts it was signed with");
console.log("PASS: Taraville reservation over HTTP");
