import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { localEnvironment } from "./dev-local.mjs";

// Project payments (ADR 0094) over real PostgREST and Storage with each actor's JWT. Synthetic fixtures, local stack only.
// Rerun-safe: actors are reused, every record carries a random suffix, nothing is deleted. SBX = a command that answers `status` for another stack.
const statusCommand: [string, string[]] = process.env.SBX ? [process.env.SBX, ["status"]] : ["supabase", ["status", "--output", "json"]];
const status: Record<string, string> = JSON.parse(execFileSync(...statusCommand, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }));
const local = localEnvironment(status);
const database = new URL(status.DB_URL);
assert.equal(database.hostname, "127.0.0.1");
assert.equal(new URL(status.API_URL).hostname, "127.0.0.1");
const admin = createClient(local.NEXT_PUBLIC_SUPABASE_URL, status.SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
function sql(query: string) {
  return execFileSync("psql", ["-X", "-h", database.hostname, "-p", database.port,
    "-U", decodeURIComponent(database.username), "-d", database.pathname.slice(1),
    "-v", "ON_ERROR_STOP=1", "-At", "-c", query], {
    encoding: "utf8", env: { ...process.env, PGPASSWORD: decodeURIComponent(database.password) }, stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}
const listed = await admin.auth.admin.listUsers({ perPage: 1000 });
assert.equal(listed.error, null);
const run = randomUUID().slice(0, 8);

async function actor(name: string, role: "sale" | "executive") {
  const email = `paydev_${name}@staff.taraville.invalid`;
  const password = `LocalOnly-${randomUUID()}`;
  const existing = listed.data.users.find(user => user.email === email);
  const result = existing
    ? await admin.auth.admin.updateUserById(existing.id, { password, email_confirm: true })
    : await admin.auth.admin.createUser({ email, password, email_confirm: true });
  assert.equal(result.error, null);
  const id = result.data.user?.id;
  assert.ok(id && /^[\da-f-]{36}$/.test(id));
  sql(`insert into public.staff(id,full_name,role,is_active) values('${id}','Synthetic pay ${name}','${role}',true)
    on conflict (id) do update set role=excluded.role,is_active=true`);
  const session = await admin.auth.signInWithPassword({ email, password });
  assert.equal(session.error, null);
  return { id, token: session.data.session!.access_token };
}
const executive = await actor("executive", "executive");
const staff = await actor("staff", "sale"); // every default grant (ADR 0080)
const nocost = await actor("nocost", "sale");
sql(`insert into private.sales_capabilities(staff_id,action,enabled,scope,changed_by) values('${nocost.id}','stock.cost_view',false,'all','${executive.id}')
  on conflict (staff_id,action) do update set enabled=false`);
type Actor = typeof executive;

async function rpc(name: string, user: Actor | null, payload: Record<string, unknown> = {}) {
  const response = await fetch(`${local.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/rpc/${name}`, {
    method: "POST", headers: {
      apikey: local.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, "Content-Type": "application/json",
      ...(user ? { Authorization: `Bearer ${user.token}` } : {}),
    }, body: JSON.stringify(payload), signal: AbortSignal.timeout(10000),
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- assertions read the JSON shape directly
  return { status: response.status, body: await response.json() as any };
}
async function ok(name: string, user: Actor, payload: Record<string, unknown> = {}) {
  const result = await rpc(name, user, payload);
  assert.equal(result.status, 200, `${name}: ${JSON.stringify(result.body)}`);
  return result.body;
}
async function fails(name: string, user: Actor | null, payload: Record<string, unknown>, http: number, message?: string) {
  const result = await rpc(name, user, payload);
  assert.equal(result.status, http, `${name}: ${JSON.stringify(result.body)}`);
  if (message) assert.equal(result.body.message, message, name);
}
const rid = () => randomUUID();
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());

// Project: register, set company and type, read it back.
const project = await ok("stock_register_project", staff, { p_site_name: `Pay site ${run}`, p_location: null, p_request_id: rid() });
const plot = await ok("stock_save_plot", staff, { p_project_id: project.id, p_plot_id: null, p_name: "Plot 1", p_is_active: true, p_request_id: rid() });
const info = { p_project_id: project.id, p_version: project.version, p_cost_kind: "customer_house", p_cost_company: null, p_request_id: rid() };
const saved = await ok("stock_set_project_cost_info", staff, info);
assert.deepEqual(await ok("stock_set_project_cost_info", staff, info), saved);
const option = (await ok("stock_project_options", staff)).find((p: { id: string }) => p.id === project.id);
assert.equal(option.cost_kind, "customer_house");
assert.equal(option.cost_company, null);

// Sub-type: added by staff; the four-argument catalog caller still works.
const added = await ok("stock_add_expense_sub_type", staff, { p_label: `Pay type ${run}`, p_cost_group: "labour", p_account_code: null, p_request_id: rid() });
await ok("stock_save_expense_category", executive, { p_id: added.id, p_label: `Pay type ${run} b`, p_is_active: true, p_request_id: rid() });
assert.equal(sql(`select cost_group from private.stock_expense_categories where id='${added.id}'`), "labour");

// Record, replay, duplicate.
const payment = {
  p_project_id: project.id, p_plot_id: plot.id, p_expense_category_id: added.id, p_payee: `Worker ${run}`, p_detail: "synthetic",
  p_claimed_on: today, p_paid_on: today, p_net_cents: "8390500", p_withheld_cents: "259500", p_tax_bill_company: "THARNTHONG",
  p_acknowledge_duplicate: false, p_request_id: rid(),
};
const made = await ok("stock_record_project_payment", staff, payment);
assert.deepEqual(await ok("stock_record_project_payment", staff, payment), made);
await fails("stock_record_project_payment", staff, { ...payment, p_net_cents: "1" }, 400, "request_conflict");
await fails("stock_record_project_payment", staff, { ...payment, p_request_id: rid() }, 400, "duplicate_project_payment");
await fails("stock_record_project_payment", nocost, { ...payment, p_request_id: rid() }, 403, "sales_permission_denied");
await fails("stock_record_project_payment", null, payment, 401);

// Reads.
const summary = await ok("stock_cost_list", staff, { p_project_id: project.id });
assert.equal(summary.row_count, 1);
assert.deepEqual(summary.groups.labour, { amount_cents: "8390500", unpaid_cents: "0", withheld_cents: "259500", gross_cents: "8650000", count: 1, unpaid_count: 0 });
assert.equal(summary.rows[0].source, "payment");
assert.equal(summary.rows[0].tax_bill_company, "THARNTHONG");
const everywhere = await ok("stock_cost_list", staff, { p_payee: `Worker ${run}` });
assert.equal(everywhere.row_count, 1);
assert.equal(everywhere.rows[0].site_name, `Pay site ${run}`);
assert.equal(everywhere.rows[0].cost_kind, "customer_house");
assert.equal(everywhere.payees[0].amount_cents, "8390500");
assert.equal((await ok("stock_cost_projects", staff)).find((p: { id: string }) => p.id === project.id).total_cents, "8390500");
assert.equal((await ok("stock_project_cost", staff, { p_project_id: project.id })).totals.paid_cents, "8390500");
for (const [name, args] of [["stock_cost_projects", {}], ["stock_cost_list", {}], ["stock_cost_list", { p_project_id: project.id }],
  ["stock_project_cost", { p_project_id: project.id }], ["stock_payment_files", { p_payment_id: made.id }]] as const) {
  await fails(name, nocost, args, 403, "sales_permission_denied");
  await fails(name, null, args, 401);
}

// Evidence: upload through Storage, attach, list, detach.
const path = `${made.id}/payment/${randomUUID()}.pdf`;
const upload = async (user: Actor) => (await fetch(`${local.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/stock-evidence/${path}`, {
  method: "POST", headers: { apikey: local.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${user.token}`, "Content-Type": "application/pdf" },
  body: "%PDF-1.4 synthetic", signal: AbortSignal.timeout(10000),
})).status;
assert.notEqual(await upload(nocost), 200);
assert.equal(await upload(staff), 200);
const file = await ok("stock_attach_payment_file", staff, { p_payment_id: made.id, p_path: path, p_request_id: rid() });
const files = await ok("stock_payment_files", staff, { p_payment_id: made.id });
assert.equal(files.files.length, 1);
assert.equal(files.can_detach, false);
await fails("stock_detach_payment_file", staff, { p_file_id: file.id, p_reason: "x", p_request_id: rid() }, 403, "executive_required");
await ok("stock_detach_payment_file", executive, { p_file_id: file.id, p_reason: "wrong file", p_request_id: rid() });

// A payment recorded as waiting is settled later, once.
const waiting = await ok("stock_record_project_payment", staff, { ...payment, p_payee: `Waiting ${run}`, p_paid_on: null, p_is_paid: false, p_request_id: rid() });
assert.equal((await ok("stock_cost_list", staff, { p_project_id: project.id, p_unpaid_only: true, p_from: today, p_to: today })).rows[0].doc_id, waiting.id);
const settling = { p_payment_id: waiting.id, p_paid_on: today, p_request_id: rid() };
await fails("stock_settle_project_payment", nocost, settling, 403, "sales_permission_denied");
await fails("stock_settle_project_payment", null, settling, 401);
assert.deepEqual(await ok("stock_settle_project_payment", staff, settling), await ok("stock_settle_project_payment", staff, settling));
await fails("stock_settle_project_payment", staff, { ...settling, p_request_id: rid() }, 400, "payment_already_settled");
await ok("stock_reverse_project_payment", executive, { p_payment_id: waiting.id, p_reason: "synthetic", p_request_id: rid() });

// Reverse.
const reversal = { p_payment_id: made.id, p_reason: "keyed twice", p_request_id: rid() };
await fails("stock_reverse_project_payment", staff, reversal, 403, "executive_required");
await ok("stock_reverse_project_payment", executive, reversal);
await fails("stock_reverse_project_payment", executive, { ...reversal, p_request_id: rid() }, 400, "already_reversed");
const after = await ok("stock_cost_list", staff, { p_project_id: project.id });
assert.equal(after.row_count, 0);
assert.equal(after.groups.labour.amount_cents, "0");

console.log("PASS: project payments over HTTP");
