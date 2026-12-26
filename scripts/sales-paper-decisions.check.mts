import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { localEnvironment } from "./dev-local.mjs";

// The rules of ADR 0096 decisions 9 to 12 and what came with them, over real PostgREST: which papers write to the customer's record,
// what stays open after signing, what a new Quality House bill prints, cancelling an instalment bill, and the kept addendum text.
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
  const email = `paperrules_${name}@staff.taraville.invalid`;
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
const refused = (result: Result, code: number, message: string, label: string) => {
  assert.equal(result.status, code, `${label}: ${JSON.stringify(result.body)}`);
  assert.equal(result.body.message, message, label);
};
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
async function proof(caseId: unknown, category: "agreement" | "acceptance") {
  const path = `${caseId}/${category}/${randomUUID()}.png`;
  const client = createClient(local.NEXT_PUBLIC_SUPABASE_URL, local.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    global: { headers: { Authorization: `Bearer ${executive.token}` } }, auth: { persistSession: false } });
  assert.equal((await client.storage.from("sales-evidence").upload(path, png, { contentType: "image/png" })).error, null);
  return path;
}
const run = (name: string, input: Record<string, unknown>, user: Actor = executive) => rpc(name, user, { ...input, p_request_id: randomUUID() });
const detail = async (id: unknown) => ok(await rpc("sales_document_detail", executive, { p_document_id: id })) as { payload: Record<string, unknown>; customer_snapshot: Record<string, unknown> };

// ---- Fixture: an unsigned Quality House project with a company in test mode.
const lead = randomUUID();
sql(`insert into public.leads(id,brand,first_name,last_name,phone,owner_id,created_by,create_request_id,create_payload_hash,privacy_mode)
values('${lead}','BAAN_KUNAPAP','Synthetic Paper','Rules','0000000000','${executive.id}','${executive.id}','${randomUUID()}',repeat('0',64),'synthetic')`);
const issuerVersion = Number(sql("select coalesce((select version from private.sales_issuers where brand='BAAN_KUNAPAP'),0)"));
ok(await run("sales_save_issuer", { p_brand: "BAAN_KUNAPAP", p_version: issuerVersion,
  p_input: { legal_name: "SYNTHETIC DEV ISSUER", address: "Local testing only", contract_text: "SYNTHETIC DEV CONTRACT - NOT COMPANY APPROVED WORDING" } }));
sql("update private.sales_issuers set is_synthetic=true where brand='BAAN_KUNAPAP'");
const project = ok(await run("walkin_open_project", { p_lead_id: lead, p_expected_version: 1 }));
const sale = ok(await run("sales_create_case", { p_lead_id: lead, p_project_id: project.id, p_unit_id: null, p_customer_id: null }));
const record = () => JSON.parse(sql(`select customer_snapshot from private.sales_cases where id='${sale.id}'`)) as Record<string, unknown>;
const contact = (input: Record<string, unknown>, version: unknown, reason = "Synthetic move", user = executive) =>
  run("sales_change_customer_contact", { p_case_id: sale.id, p_version: version, p_input: { address_parts: {}, ...input }, p_reason: reason }, user);

// ---- Decision 10: while unsigned, the papers write the customer back to the project.
const quotePaper = { schema_version: 1, customer_name: "Synthetic Corrected", customer_phone: "0811111111", customer_address: "1 Quotation road", site_address: "",
  salesperson: "", manager: "", work_type: "", document_date: "2026-11-01", footnote: "" };
const house = { model: "Synthetic house", stories: "2", bedrooms: "3", kitchens: "1", bathrooms: "2", usable_area: "180" };
const offer = (version: unknown, input: Record<string, unknown> = {}) => run("sales_issue_quotation", { p_case_id: sale.id, p_version: version,
  p_input: { house, total_cents: "1000000", spec_rows: [], exclusions: [], description: "Synthetic construction", paper: quotePaper, ...input } });
const offered = ok(await offer(sale.version));
assert.deepEqual([record().full_name, record().phone, record().address], ["Synthetic Corrected", "0811111111", "1 Quotation road"]);
sql(`update private.sales_cases set customer_snapshot=customer_snapshot||'{"phone":"0866666666"}' where id='${sale.id}'`);
const repeated = ok(await offer(offered.version, { description: " " }));
assert.equal(record().phone, "0866666666", "A new edition that only repeats the last one leaves the corrected record alone");
assert.equal((await detail(repeated.document_id)).payload.description, "", "An empty description stays empty, as the page says");
const quote = ok(await offer(repeated.version, { follows_customer: true }));
assert.equal(record().phone, "0811111111");
const signedPath = await proof(sale.id, "agreement");
const accepted = ok(await run("sales_accept_quotation", { p_document_id: quote.document_id, p_version: quote.version, p_evidence_path: signedPath }));
refused(await contact({ phone: "0822222222", address: "2 Early road" }, accepted.version), 400, "contact_change_unavailable", "before signing the whole customer is still open");
const nationalId = "1101700230708";
const contractPaper = { schema_version: 1, signing_place: "Synthetic office", signing_date: "2026-11-05", employer_national_id: nationalId, contractor_name: "Synthetic company",
  contractor_address: "Local testing only", contractor_representative: "Synthetic director", contractor_national_id: nationalId, witness_1: "", witness_2: "", duration_days: "180", extra_clauses: ["Synthetic clause"], conditions: "", notes: "" };
const schedule = [1000, 1800, 1800, 1800, 1800, 1800].map((basis_points, index) => ({ basis_points, label: `Synthetic instalment ${index}`, progress_percent: index === 0 ? null : index * 20 }));
const save = (version: unknown, address: string, kept?: Record<string, unknown>, follows = false) => run("sales_save_contract_draft", { p_case_id: sale.id, p_version: version, p_quotation_id: quote.document_id,
  p_document_id: kept?.document_id ?? null, p_document_version: kept?.document_version ?? null,
  p_input: { customer: { full_name: "Synthetic Signer", phone: "0844444444", site_address: "Synthetic site" }, start_date: "2026-11-08", schedule,
    contract_paper: { ...contractPaper, employer_address: address }, ...(follows ? { follows_customer: true } : {}) } });
const first = ok(await save(accepted.version, ""));
assert.deepEqual([record().full_name, record().phone, record().address], ["Synthetic Signer", "0844444444", "1 Quotation road"], "An empty address on the contract erases nothing");
const draft = ok(await save(first.version, "3 Contract road", first));
assert.equal(record().address, "3 Contract road");
assert.equal((await detail(draft.document_id)).payload.customer_recorded, true);
// Someone corrects the record, then the draft is saved with the words it already had. Only a page that starts with the correction may put them back.
const correct = (phone: string) => sql(`update private.sales_cases set customer_snapshot=customer_snapshot||'{"phone":"${phone}"}' where id='${sale.id}'`);
correct("0855555555");
let resaved = ok(await save(draft.version, "3 Contract road", draft));
assert.equal(record().phone, "0855555555", "A draft that only repeats itself leaves the corrected record alone");
sql(`update private.sales_documents set payload=payload-'customer_recorded' where id='${draft.document_id}'`);
resaved = ok(await save(resaved.version, "3 Contract road", resaved, true));
assert.equal(record().phone, "0855555555", "Neither does a draft from before this release, whose page could not show the correction");
resaved = ok(await save(resaved.version, "3 Contract road", resaved, true));
assert.equal(record().phone, "0844444444", "What is typed on a page that shows the correction is meant");
const locked = ok(await run("sales_lock_contract", { p_document_id: resaved.document_id, p_version: resaved.version, p_document_version: resaved.document_version }));
const signed = ok(await run("sales_sign_contract", { p_document_id: locked.document_id, p_version: locked.version, p_evidence_path: signedPath }));
console.log("ok: quotation and contract write name, phone and address back to the project until it is signed");

// ---- Decision 9: after signing only the address and phone, with a reason, for papers made later.
const moved = { phone: "0833333333", address: "4 Moved road" };
refused(await contact(moved, signed.version, " "), 400, "contact_reason_required", "no reason");
refused(await contact({ phone: "0844444444", address: "3 Contract road" }, signed.version), 400, "contact_unchanged", "nothing changed");
refused(await contact({ ...moved, full_name: "Someone else" }, signed.version), 400, "invalid_customer_snapshot", "the name is the contract's");
refused(await contact(moved, Number(signed.version) - 1), 409, "stale_case", "someone saved first");
ok(await run("sales_set_capability", { p_staff_id: staff.id, p_action: "financial.prepare", p_scope: "own", p_enabled: false }));
refused(await contact(moved, signed.version, "Synthetic move", staff), 403, "sales_permission_denied", "without the right to prepare papers");
const changed = ok(await contact(moved, signed.version));
assert.deepEqual([record().full_name, record().phone, record().address], ["Synthetic Signer", moved.phone, moved.address]);
const { before, after } = JSON.parse(sql(`select detail from private.sales_events where case_id='${sale.id}' and action='customer.contact' order by id desc limit 1`));
assert.deepEqual([before.phone, after.phone, "address_parts" in before, "address_parts" in after], ["0844444444", moved.phone, true, true], "The history keeps every part of the address, before and after");
const contractNow = await detail(locked.document_id);
assert.equal(contractNow.customer_snapshot.phone === moved.phone, false, "The signed contract keeps what was signed");
console.log("ok: a signed customer changes address and phone only, with a reason and the right to prepare papers");

// ---- Decisions 11 and 12: a new bill ticks the detached house and prints the signed ID number. Its cancellation is new too.
const instalments = ok(await rpc("sales_agreement_detail", executive, { p_case_id: sale.id })).instalments as { id: string; gross_cents: string; credit_cents: string }[];
const issue = (version: unknown) => run("sales_issue_invoice", { p_instalment_id: instalments[0].id, p_version: version, p_due_date: "2026-11-30" });
const bill = ok(await issue(changed.version));
const billPaper = await detail(bill.document_id);
assert.deepEqual([billPaper.payload.building_type, billPaper.customer_snapshot.tax_id, billPaper.customer_snapshot.address], ["detached_house", nationalId, moved.address]);
const cancel = (id: unknown, version: unknown) => run("sales_cancel_invoice", { p_document_id: id, p_version: version, p_reason: "Synthetic wrong date" });
const cancelled = ok(await cancel(bill.document_id, bill.version));
const again = ok(await issue(cancelled.version));
assert.notEqual(again.document_id, bill.document_id, "The instalment can be billed again under a new number");
const prepared = ok(await run("sales_prepare_payment", { p_case_id: sale.id, p_version: again.version, p_input: { kind: "instalment", invoice_id: again.invoice_id,
  amount_cents: "100000", method: "cash", paid_date: "2026-11-11", payer_name: "Synthetic payer", description: "Synthetic deposit" } }));
refused(await cancel(again.document_id, prepared.version), 400, "invoice_has_payment", "money waits on the bill");
const received = ok(await run("sales_confirm_payment", { p_payment_request_id: prepared.payment_request_id, p_version: prepared.version, p_funds_confirmed: true }));
const receiptPaper = await detail(received.document_id);
assert.deepEqual([receiptPaper.payload.building_type, receiptPaper.customer_snapshot.tax_id], ["detached_house", nationalId]);
refused(await cancel(again.document_id, received.version), 400, "invoice_has_payment", "money was received on the bill");
console.log("ok: a new bill and receipt tick the house and print the number; a bill without money is cancelled and issued again");

// ---- An amendment made from now on prints both schedules.
const amendment = ok(await run("sales_amend_contract", { p_case_id: sale.id, p_version: received.version, p_reason: "Synthetic change", p_agreement_text: "Synthetic signed adjustment",
  p_rows: instalments.map((row, index) => ({ id: row.id, gross_cents: index === 5 ? String(Number(row.gross_cents) + 5000) : row.gross_cents, credit_cents: row.credit_cents })),
  p_work_changed: false, p_evidence_path: signedPath }));
const amended = (await detail(amendment.document_id)).payload;
assert.equal(amended.prints_schedule, true);
assert.equal((amended.previous_schedule as unknown[]).length, 6); assert.equal((amended.revised_amounts as unknown[]).length, 6);
console.log("ok: a new amendment is marked to print its old and new instalments");

// ---- The addendum text is kept from printing to attaching.
const text = { date: "2026-11-20", extra_clauses: ["Synthetic clause"], conditions: "", notes: "" };
const kept = () => rpc("sales_addendum_draft", executive, { p_contract_id: locked.document_id });
const keep = (version: number | null, input: unknown, user = executive) => rpc("sales_keep_addendum_draft", user, { p_contract_id: locked.document_id, p_version: version, p_input: input });
assert.equal(ok(await kept()), null);
refused(await keep(null, text, staff), 403, "sales_permission_denied", "without the right to prepare papers");
const printed = ok(await keep(null, text)).version as number;
refused(await keep(null, text), 409, "stale_document", "someone else kept a text first");
const reworded = ok(await keep(printed, { ...text, notes: "Synthetic note" })).version as number;
refused(await keep(printed, text), 409, "stale_document", "the text was changed since");
assert.deepEqual(ok(await kept()).input, { ...text, notes: "Synthetic note" });
ok(await keep(reworded, null));
assert.equal(ok(await kept()), null, "Thrown away on request");
ok(await keep(null, text));
for (const version of [printed, reworded]) refused(await keep(version, { ...text, notes: "Old page" }), 409, "stale_document", "a page from before the text was thrown away");
const attached = ok(await run("sales_add_contract_addendum", { p_document_id: locked.document_id, p_version: amendment.version, p_input: text, p_evidence_path: signedPath }));
assert.equal(ok(await kept()), null, "The signed copy replaces the kept text");
console.log("ok: addendum text is kept, replaced, thrown away and gone once its signed copy is attached");

// ---- A bill that an amendment brought to nothing is settled: cancelling it would only ask for a new one of 0 baht.
const bangkokDay = (ahead: number) => new Date(Date.now() + 7 * 3600_000 + ahead * 86_400_000).toISOString().slice(0, 10);
const inspected = ok(await run("sales_record_acceptance_dated", { p_acceptance_date: bangkokDay(0), p_instalment_id: instalments[1].id, p_version: attached.version, p_inspected: true, p_customer_accepted: true, p_evidence_path: await proof(sale.id, "acceptance"), p_note: "Synthetic acceptance" }));
const open = ok(await run("sales_issue_invoice", { p_instalment_id: instalments[1].id, p_version: inspected.version, p_due_date: bangkokDay(30) }));
const canCancel = async () => (ok(await rpc("sales_agreement_detail", executive, { p_case_id: sale.id })).instalments as { id: string; can_cancel_invoice: boolean }[]).find(row => row.id === instalments[1].id)!.can_cancel_invoice;
assert.equal(await canCancel(), true, "Nothing was paid on it yet");
const emptied = ok(await run("sales_amend_contract", { p_case_id: sale.id, p_version: open.version, p_reason: "Synthetic change", p_agreement_text: "Synthetic instalment dropped",
  p_rows: instalments.map((row, index) => ({ id: row.id, gross_cents: index === 1 ? "0" : row.gross_cents, credit_cents: index === 1 ? "0" : row.credit_cents })), p_work_changed: false, p_evidence_path: signedPath }));
assert.equal(await canCancel(), false);
refused(await cancel(open.document_id, emptied.version), 400, "invoice_has_payment", "nothing is left on the bill");
console.log("ok: a bill amended to nothing stays");
console.log("PASS: paper decisions over HTTP");
