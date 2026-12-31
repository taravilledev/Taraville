import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { localEnvironment } from "./dev-local.mjs";

// TV-1, over real PostgREST: two notes issued with the same number at the same moment, the grants of the three functions,
// and a retry of the same request. The rules themselves are in supabase/checks/billing-note.check.sql.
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
  const email = `billingnote_${name}@staff.taraville.invalid`;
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

sql(`insert into private.sales_issuers(brand,legal_name,address,payment_accounts,updated_by)
  values('BAAN_KUNAPAP','Synthetic company','Synthetic address','[{"bank":"Synthetic bank","account_name":"Synthetic","account_number":"000-0-00000-1"}]','${executive.id}')
  on conflict(brand) do update set payment_accounts=case when jsonb_array_length(private.sales_issuers.payment_accounts)=0 then excluded.payment_accounts
    else private.sales_issuers.payment_accounts end`);
function project() {
  const [lead, customer, job, sale] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
  sql(`insert into public.leads(id,brand,first_name,last_name,phone,owner_id,created_by,create_request_id,create_payload_hash,privacy_mode)
    values('${lead}','BAAN_KUNAPAP','Synthetic Billing','Note','0000000000','${staff.id}','${staff.id}','${randomUUID()}',repeat('0',64),'synthetic');
  insert into private.sales_customers(id,brand,full_name,created_by) values('${customer}','BAAN_KUNAPAP','Synthetic Billing Note','${staff.id}');
  insert into public.projects(id,code,brand,lead_id,created_by,create_request_id) values('${job}','SYN-${job.slice(0, 8)}','BAAN_KUNAPAP','${lead}','${staff.id}','${randomUUID()}');
  insert into private.sales_cases(id,code,brand,lead_id,project_id,customer_id,responsible_id,status,customer_snapshot,created_by)
    values('${sale}','SYN-${job.slice(0, 8)}','BAAN_KUNAPAP','${lead}','${job}','${customer}','${staff.id}','contracted','{"full_name":"Synthetic Billing Note"}','${staff.id}')`);
  return sale;
}
const [first, second] = [project(), project()];
const version = (id: string) => Number(sql(`select version from private.sales_cases where id='${id}'`));
const next = async () => {
  const { year, next } = ok(await rpc("sales_next_billing_note", staff, { p_case_id: first }));
  return `INV${year}-${String(next ?? 1).padStart(4, "0")}`;
};
const input = (number: string) => ({ number, category: "", payment_condition: "Synthetic", items: [{ title: "Synthetic", amount_cents: "100" }] });
const issue = (id: string, number: string) => rpc("sales_issue_billing_note", staff,
  { p_case_id: id, p_version: version(id), p_input: input(number), p_request_id: randomUUID() });

// ---- Two projects, one number, one moment: one note, and the other is told the number is taken.
for (let round = 0; round < 10; round += 1) {
  const number = await next();
  const both = await Promise.all([issue(first, number), issue(second, number)]);
  assert.deepEqual(both.map(result => result.status).sort(), [200, 409], JSON.stringify(both));
  refused(both.find(result => result.status !== 200)!, 409, "billing_note_number_taken", "the other issue");
  assert.equal(sql(`select count(*) from private.sales_documents where number='${number}'`), "1");
}

// ---- The same request sent twice at once gives one note.
const twice = { p_case_id: first, p_version: version(first), p_input: input(await next()), p_request_id: randomUUID() };
const [one, two] = (await Promise.all([rpc("sales_issue_billing_note", staff, twice), rpc("sales_issue_billing_note", staff, twice)])).map(ok);
assert.deepEqual(one, two);

// ---- Cancelled over HTTP, and its number stays taken.
ok(await rpc("sales_cancel_billing_note", staff, { p_document_id: one.document_id, p_version: version(first), p_reason: "Synthetic", p_request_id: randomUUID() }));
refused(await issue(second, twice.p_input.number), 409, "billing_note_number_taken", "a cancelled number");

// ---- Nobody without a session.
for (const name of ["sales_next_billing_note", "sales_issue_billing_note", "sales_cancel_billing_note"]) {
  assert.equal(sql(`select has_function_privilege('anon',oid,'execute') from pg_proc where proname='${name}' and pronamespace='public'::regnamespace`), "f", name);
}
console.log("Billing note: one note per number under concurrency, safe retries, no anonymous access");
