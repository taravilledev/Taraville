import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createClient } from "@supabase/supabase-js";
import { localEnvironment } from "./dev-local.mjs";

// Stock RPCs (contract-stock-mvp B1-B4) over real PostgREST with each actor's JWT. Synthetic fixtures, local stack only.
// Rerun-safe: actors are reused (grants reset each run), every record carries a random suffix, nothing is deleted.
assert.equal(process.argv.length, 2);
const status: Record<string, string> = JSON.parse(execFileSync("supabase", ["status", "--output", "json"], {
  encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
}));
const local = localEnvironment(status);
const database = new URL(status.DB_URL);
assert.equal(database.hostname, "127.0.0.1");
assert.equal(database.port, "54322");
const admin = createClient(local.NEXT_PUBLIC_SUPABASE_URL, status.SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
function sql(query: string) {
  return execFileSync("psql", ["-X", "-h", database.hostname, "-p", database.port,
    "-U", decodeURIComponent(database.username), "-d", database.pathname.slice(1),
    "-v", "ON_ERROR_STOP=1", "-At", "-c", query], {
    encoding: "utf8", env: { ...process.env, PGPASSWORD: decodeURIComponent(database.password) },
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}
const listed = await admin.auth.admin.listUsers({ perPage: 1000 });
assert.equal(listed.error, null);
const run = randomUUID().slice(0, 8);

// The Login Server Action is only exercised when `npm run dev:local` is already serving port 3100.
const appUp = await fetch("http://127.0.0.1:3100/login", { signal: AbortSignal.timeout(30000) }).then(r => r.status < 500, () => false);
const nodeRequire = createRequire(import.meta.url);
async function loginAction(username: string, password: string) {
  const { encodeReply } = nodeRequire("next/dist/compiled/react-server-dom-webpack/client.node") as {
    encodeReply(value: unknown[]): Promise<string | FormData>;
  };
  const manifest = JSON.parse(readFileSync(new URL("../.next/dev/server/server-reference-manifest.json", import.meta.url), "utf8")) as {
    node: Record<string, { filename: string; exportedName: string }>;
  };
  const action = Object.entries(manifest.node).find(([, e]) => e.filename === "src/app/(backoffice)/login/actions.ts" && e.exportedName === "login");
  assert.ok(action, "The actual dev Server Action must be compiled");
  const form = new FormData();
  form.set("username", username); form.set("password", password);
  const response = await fetch("http://127.0.0.1:3100/login", {
    method: "POST", redirect: "manual", body: await encodeReply([{ error: "" }, form]), headers: {
      Origin: "http://127.0.0.1:3100", Accept: "text/x-component", "Next-Action": action[0],
    }, signal: AbortSignal.timeout(30000),
  });
  await response.text();
  return response;
}

async function actor(name: string, role: "sale" | "executive", landing: string) {
  const username = `stockdev_${name}`;
  const email = `${username}@staff.taraville.invalid`;
  const password = `LocalOnly-${randomUUID()}`;
  const existing = listed.data.users.find(user => user.email === email);
  const result = existing
    ? await admin.auth.admin.updateUserById(existing.id, { password, email_confirm: true })
    : await admin.auth.admin.createUser({ email, password, email_confirm: true });
  assert.equal(result.error, null);
  const id = result.data.user?.id;
  assert.ok(id && /^[\da-f-]{36}$/.test(id));
  sql(`insert into public.staff(id,full_name,role,is_active) values('${id}','Synthetic ${name}','${role}',true)
    on conflict (id) do update set role=excluded.role,full_name=excluded.full_name,is_active=true`);
  const session = await admin.auth.signInWithPassword({ email, password });
  assert.equal(session.error, null);
  assert.ok(session.data.session);
  if (appUp) {
    await fetch("http://127.0.0.1:3100/login", { signal: AbortSignal.timeout(30000) }).then(r => r.text());
    const login = await loginAction(username, password);
    assert.ok(login.headers.get("x-action-redirect")?.startsWith(landing), `Login Server Action for ${name} must land on ${landing}`);
    assert.ok(login.headers.getSetCookie().some(value => value.startsWith("sb-")), "Login must persist the local session");
  }
  return { id, token: session.data.session.access_token };
}
const executive = await actor("executive", "executive", "/dashboard");
const plain = await actor("plain", "sale", "/dashboard"); // sale, no Stock grant
const viewer = await actor("viewer", "sale", "/dashboard"); // sale, stock.view only
const full = await actor("full", "sale", "/dashboard"); // sale, every Stock grant
const maint = await actor("maint", "sale", "/dashboard"); // sale, view + maintain grants
const noview = await actor("noview", "sale", "/dashboard"); // sale, stock.project.maintain WITHOUT stock.view
const bare = await actor("bare", "sale", "/dashboard"); // sale, every action switched off
type Actor = typeof executive;

async function request(path: string, user: Actor | null, payload?: Record<string, unknown>) {
  const response = await fetch(`${local.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/${path}`, {
    method: payload ? "POST" : "GET", headers: {
      apikey: local.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, "Content-Type": "application/json",
      ...(user ? { Authorization: `Bearer ${user.token}` } : {}),
    }, ...(payload ? { body: JSON.stringify(payload) } : {}), signal: AbortSignal.timeout(10000),
  });
  const body: unknown = await response.json();
  return { status: response.status, body };
}
type Result = Awaited<ReturnType<typeof request>>;
function object(value: unknown): Record<string, unknown> {
  assert.ok(value && typeof value === "object" && !Array.isArray(value), JSON.stringify(value));
  return value as Record<string, unknown>;
}
function list(value: unknown): Record<string, unknown>[] {
  assert.ok(Array.isArray(value), JSON.stringify(value));
  return value.map(object);
}
function ok(result: Result) {
  assert.equal(result.status, 200, JSON.stringify(result.body));
  return object(result.body);
}
function fails(result: Result, httpStatus: number, code: string, message: string) {
  assert.equal(result.status, httpStatus, JSON.stringify(result.body));
  const body = object(result.body);
  assert.equal(body.code, code, JSON.stringify(body));
  assert.equal(body.message, message, JSON.stringify(body));
}
const denied = (result: Result, message = "sales_permission_denied") => fails(result, 403, "42501", message);
const invalid = (result: Result, message: string) => fails(result, 400, "22023", message);
const stale = (result: Result, message: string) => fails(result, 409, "PT409", message);
const conflict = (result: Result) => invalid(result, "request_conflict");
const rpc = (name: string, user: Actor | null, payload: Record<string, unknown> = {}) => request(`rpc/${name}`, user, payload);
const rid = () => randomUUID();

// ---- Grants. Every non-executive actor is reset to an explicit state each run (earlier runs leave rows behind).
const STOCK_ACTIONS = ["stock.view", "stock.cost_view", "stock.receive", "stock.issue",
  "stock.product.maintain", "stock.supplier.maintain", "stock.project.maintain"] as const;
const FLAG: Record<(typeof STOCK_ACTIONS)[number], string> = {
  "stock.view": "view", "stock.cost_view": "cost_view", "stock.receive": "receive", "stock.issue": "issue",
  "stock.product.maintain": "product_maintain", "stock.supplier.maintain": "supplier_maintain", "stock.project.maintain": "project_maintain",
};
const grant = async (user: Actor, action: string, enabled: boolean) => ok(await rpc("sales_set_capability", executive, {
  p_staff_id: user.id, p_action: action, p_enabled: enabled, p_scope: "all", p_request_id: rid(),
}));
async function setGrants(user: Actor, enabled: readonly string[]) {
  for (const action of STOCK_ACTIONS) await grant(user, action, enabled.includes(action));
}
const MAINTAIN = ["stock.view", "stock.project.maintain", "stock.product.maintain", "stock.supplier.maintain"];
// ADR 0080: a sale holds every action by default, so each non-executive actor starts with all of them switched off
// (per-person rows override the defaults) and the cases below enable only what they test.
sql(`insert into private.sales_capabilities(staff_id,action,enabled,scope,changed_by)
  select s.id, a, false, 'all', '${executive.id}' from public.staff s, unnest(private.sales_default_actions('sale') || array['refund.approve','receipt.cancel']) a
  where s.id in ('${[plain, viewer, full, maint, noview, bare].map(user => user.id).join("','")}')
  on conflict (staff_id, action) do update set enabled=false, scope='all'`);
await setGrants(plain, []);
await setGrants(viewer, ["stock.view"]);
await setGrants(full, [...STOCK_ACTIONS]);
await setGrants(maint, MAINTAIN);
await setGrants(noview, ["stock.project.maintain"]);
await setGrants(bare, []);

// ---- 1. Anonymous callers are refused on every public stock_* RPC (and the grant RPC).
const u = rid();
const publicRpcs: [string, Record<string, unknown>][] = [
  ["stock_access", {}], ["stock_catalog", {}], ["stock_project_options", { p_search: null, p_include_cancelled: false }],
  ["stock_register_project", { p_site_name: "x", p_location: "x", p_request_id: u }],
  ["stock_update_project", { p_project_id: u, p_version: 1, p_site_name: "x", p_location: "x", p_request_id: u }],
  ["stock_save_plot", { p_project_id: u, p_plot_id: null, p_name: "x", p_is_active: true, p_request_id: u }],
  ["stock_save_unit", { p_id: null, p_label: "x", p_is_active: true, p_request_id: u }],
  ["stock_save_expense_category", { p_id: null, p_label: "x", p_is_active: true, p_request_id: u }],
  ["stock_save_product", { p_id: null, p_name: "x", p_unit_id: u, p_qty_decimals: 0, p_is_active: true, p_version: null, p_request_id: u }],
  ["stock_save_supplier", { p_id: null, p_name: "x", p_tax_id: null, p_contact: null, p_phone: null, p_address: null, p_is_active: true, p_version: null, p_request_id: u }],
  ["sales_set_capability", { p_staff_id: u, p_action: "stock.view", p_enabled: true, p_scope: "all", p_request_id: u }],
];
for (const [name, args] of publicRpcs) {
  const anon = await rpc(name, null, args);
  assert.ok([401, 403].includes(anon.status), `${name} anonymous -> ${anon.status}`);
}

// ---- 2. A sale without a Stock grant is refused; stock_access says so.
const noAccess = { view: false, cost_view: false, receive: false, issue: false, product_maintain: false,
  supplier_maintain: false, project_maintain: false, is_executive: false };
assert.deepEqual(ok(await rpc("stock_access", plain)), noAccess);
denied(await rpc("stock_catalog", plain));
denied(await rpc("stock_project_options", plain));
denied(await rpc("stock_register_project", plain, { p_site_name: `Site ${run}`, p_location: null, p_request_id: rid() }));
denied(await rpc("stock_save_product", plain, { p_id: null, p_name: `P ${run}`, p_unit_id: rid(), p_qty_decimals: 0, p_is_active: true, p_version: null, p_request_id: rid() }));
denied(await rpc("stock_save_supplier", plain, { p_id: null, p_name: `S ${run}`, p_tax_id: null, p_contact: null, p_phone: null, p_address: null, p_is_active: true, p_version: null, p_request_id: rid() }));
denied(await rpc("stock_save_plot", plain, { p_project_id: rid(), p_plot_id: null, p_name: "A", p_is_active: true, p_request_id: rid() }), "sales_permission_denied");
fails(await rpc("stock_save_unit", plain, { p_id: null, p_label: `U ${run}`, p_is_active: true, p_request_id: rid() }), 403, "42501", "executive_required");

// ---- 3. Each Stock action does exactly what it grants (stock_access flags), scope and grant rules.
assert.deepEqual(ok(await rpc("stock_access", executive)), { ...Object.fromEntries(Object.values(FLAG).map(k => [k, true])), is_executive: true });
assert.deepEqual(ok(await rpc("stock_access", viewer)), { ...noAccess, view: true });
assert.deepEqual(ok(await rpc("stock_access", maint)), { ...noAccess, view: true, project_maintain: true, product_maintain: true, supplier_maintain: true });
assert.deepEqual(ok(await rpc("stock_access", noview)), { ...noAccess, project_maintain: true }, "Grants are never auto-added");
assert.deepEqual(ok(await rpc("stock_access", bare)), noAccess);
for (const action of STOCK_ACTIONS) { // one grant at a time on a sale user
  await grant(bare, action, true);
  assert.deepEqual(ok(await rpc("stock_access", bare)), { ...noAccess, [FLAG[action]]: true }, action);
  await grant(bare, action, false);
}
assert.deepEqual(ok(await rpc("stock_access", bare)), noAccess);
// read-only grant: can read, cannot write
ok(await rpc("stock_catalog", viewer));
list(ok0(await rpc("stock_project_options", viewer)));
denied(await rpc("stock_register_project", viewer, { p_site_name: `Site ${run}`, p_location: null, p_request_id: rid() }));
denied(await rpc("stock_save_product", viewer, { p_id: null, p_name: `P ${run}`, p_unit_id: rid(), p_qty_decimals: 0, p_is_active: true, p_version: null, p_request_id: rid() }));
denied(await rpc("stock_save_supplier", viewer, { p_id: null, p_name: `S ${run}`, p_tax_id: null, p_contact: null, p_phone: null, p_address: null, p_is_active: true, p_version: null, p_request_id: rid() }));
// "Implies": a maintain grant without stock.view is not enough, and reads need view
denied(await rpc("stock_register_project", noview, { p_site_name: `Site ${run}`, p_location: null, p_request_id: rid() }));
denied(await rpc("stock_catalog", noview));
denied(await rpc("stock_catalog", bare));
// scope and grant rules
for (const action of ["stock.view", "stock.project.maintain"]) {
  invalid(await rpc("sales_set_capability", executive, { p_staff_id: bare.id, p_action: action, p_enabled: true, p_scope: "own", p_request_id: rid() }), "stock_scope_all_only");
}
fails(await rpc("sales_set_capability", executive, { p_staff_id: bare.id, p_action: "stock.bogus", p_enabled: true, p_scope: "all", p_request_id: rid() }), 400, "23514",
  'new row for relation "sales_capabilities" violates check constraint "sales_capabilities_action_check"');
// ADR 0080 retired the stock-only role, so granting a non-Stock action to anyone is no longer refused (stock_only_role is gone).
invalid(await rpc("sales_set_capability", executive, { p_staff_id: rid(), p_action: "stock.view", p_enabled: true, p_scope: "all", p_request_id: rid() }), "active_staff_required");
const grantArgs = { p_staff_id: viewer.id, p_action: "stock.issue", p_enabled: false, p_scope: "all", p_request_id: rid() };
fails(await rpc("sales_set_capability", full, grantArgs), 403, "42501", "executive_required"); // a sale holding every grant still cannot grant
fails(await rpc("sales_set_capability", maint, grantArgs), 403, "42501", "executive_required"); // a sale cannot grant, whatever it holds
assert.deepEqual(ok(await rpc("sales_set_capability", executive, grantArgs)), { ok: true });
assert.deepEqual(ok(await rpc("sales_set_capability", executive, grantArgs)), { ok: true }, "grant replay");
conflict(await rpc("sales_set_capability", executive, { ...grantArgs, p_enabled: true }));
// revocation and deactivation apply to a token already issued
await grant(maint, "stock.project.maintain", false);
denied(await rpc("stock_register_project", maint, { p_site_name: `Site ${run}`, p_location: null, p_request_id: rid() }));
await grant(maint, "stock.project.maintain", true);
sql(`update public.staff set is_active=false where id='${maint.id}'`);
fails(await rpc("stock_catalog", maint), 403, "42501", "active_staff_required");
sql(`update public.staff set is_active=true where id='${maint.id}'`);
ok(await rpc("stock_catalog", maint));

// ---- 4. Executive-only powers are role checks: a sale holding every Stock grant is refused.
const exec403 = (result: Result) => fails(result, 403, "42501", "executive_required");
exec403(await rpc("stock_save_unit", full, { p_id: null, p_label: `U ${run}`, p_is_active: true, p_request_id: rid() }));
exec403(await rpc("stock_save_unit", maint, { p_id: null, p_label: `U ${run}`, p_is_active: true, p_request_id: rid() }));
exec403(await rpc("stock_save_expense_category", full, { p_id: null, p_label: `C ${run}`, p_is_active: true, p_request_id: rid() }));
exec403(await rpc("stock_save_expense_category", maint, { p_id: null, p_label: `C ${run}`, p_is_active: true, p_request_id: rid() }));
exec403(await rpc("stock_project_options", full, { p_search: null, p_include_cancelled: true }));
exec403(await rpc("stock_project_options", maint, { p_search: null, p_include_cancelled: true }));

// ---- 5. Own staff row readable (staff_read lets every sale and executive read all staff rows, so no "other rows hidden" check). (ADR 0080 retired the stock-only role: "staff cannot use sales / walk-in" no longer holds.)
const staffRow = await request(`staff?id=eq.${maint.id}&select=id,role,is_active`, maint);
assert.equal(staffRow.status, 200);
assert.deepEqual(staffRow.body, [{ id: maint.id, role: "sale", is_active: true }]);

// ---- 6. Write RPCs: success, replay, request conflict, stale version, invalid input.
const countSql = (query: string) => Number(sql(query));
// projects
const siteName = `Site ${run}`;
const regArgs = { p_site_name: siteName, p_location: "Plot field", p_request_id: rid() };
const registered = ok(await rpc("stock_register_project", maint, regArgs));
assert.ok(/^BKP/.test(String(registered.code)) && registered.version === 1, JSON.stringify(registered));
assert.deepEqual(ok(await rpc("stock_register_project", maint, regArgs)), registered, "register replay returns the same result");
assert.equal(countSql(`select count(*) from public.projects where create_request_id='${regArgs.p_request_id}'`), 1, "replay creates no duplicate");
conflict(await rpc("stock_register_project", maint, { ...regArgs, p_site_name: `${siteName} other` }));
invalid(await rpc("stock_register_project", maint, { ...regArgs, p_site_name: "   ", p_request_id: rid() }), "invalid_site_name");
invalid(await rpc("stock_register_project", maint, { ...regArgs, p_location: "x".repeat(501), p_request_id: rid() }), "invalid_location");
const projectId = String(registered.id);
const upArgs = { p_project_id: projectId, p_version: 1, p_site_name: `${siteName} v2`, p_location: "Moved", p_request_id: rid() };
assert.deepEqual(ok(await rpc("stock_update_project", maint, upArgs)), { id: projectId, version: 2 });
assert.deepEqual(ok(await rpc("stock_update_project", maint, upArgs)), { id: projectId, version: 2 }, "update replay does not bump twice");
assert.equal(countSql(`select version from public.projects where id='${projectId}'`), 2);
conflict(await rpc("stock_update_project", maint, { ...upArgs, p_location: "Else" }));
stale(await rpc("stock_update_project", maint, { ...upArgs, p_request_id: rid() }), "stale_project"); // version 1 again
invalid(await rpc("stock_update_project", maint, { ...upArgs, p_version: 2, p_site_name: " ", p_request_id: rid() }), "invalid_site_name");
fails(await rpc("stock_update_project", maint, { ...upArgs, p_project_id: rid(), p_request_id: rid() }), 403, "42501", "project_unavailable");
denied(await rpc("stock_update_project", viewer, { ...upArgs, p_version: 2, p_request_id: rid() }));
// plots
const plotArgs = { p_project_id: projectId, p_plot_id: null, p_name: `Plot ${run}`, p_is_active: true, p_request_id: rid() };
const plot = ok(await rpc("stock_save_plot", maint, plotArgs));
assert.equal(plot.project_id, projectId);
assert.deepEqual(ok(await rpc("stock_save_plot", maint, plotArgs)), plot, "plot replay returns the same result");
assert.equal(countSql(`select count(*) from private.stock_project_plots where project_id='${projectId}'`), 1, "replay creates no duplicate plot");
conflict(await rpc("stock_save_plot", maint, { ...plotArgs, p_name: `Plot ${run} b` }));
fails(await rpc("stock_save_plot", maint, { ...plotArgs, p_name: ` plot ${run} `, p_request_id: rid() }), 409, "23505", "duplicate_plot_name");
invalid(await rpc("stock_save_plot", maint, { ...plotArgs, p_name: "", p_request_id: rid() }), "invalid_plot");
invalid(await rpc("stock_save_plot", maint, { ...plotArgs, p_name: "y".repeat(101), p_request_id: rid() }), "invalid_plot");
invalid(await rpc("stock_save_plot", maint, { ...plotArgs, p_name: "ok", p_is_active: null, p_request_id: rid() }), "invalid_plot");
const plotRename = { ...plotArgs, p_plot_id: plot.id, p_name: `Plot ${run} B`, p_is_active: false, p_request_id: rid() };
assert.deepEqual(ok(await rpc("stock_save_plot", maint, plotRename)), plot);
fails(await rpc("stock_save_plot", maint, { ...plotRename, p_plot_id: rid(), p_request_id: rid() }), 403, "42501", "plot_unavailable");
// the picker shape the UI reads
const searchOptions = list(ok0(await rpc("stock_project_options", maint, { p_search: run, p_include_cancelled: false })));
function ok0(result: Result) {
  assert.equal(result.status, 200, JSON.stringify(result.body));
  return result.body;
}
const mine = searchOptions.find(p => p.id === projectId);
assert.ok(mine, "registered Project is searchable by site name");
assert.deepEqual(Object.keys(mine).sort(), ["code", "cost_company", "cost_kind", "id", "location", "origin", "plots", "site_name", "status", "version"]);
assert.deepEqual({ ...mine, plots: undefined }, { id: projectId, code: registered.code, site_name: `${siteName} v2`, location: "Moved",
  status: "active", origin: "stock", version: 2, cost_kind: null, cost_company: null, plots: undefined });
assert.deepEqual(mine.plots, [{ id: plot.id, name: `Plot ${run} B`, is_active: false }], "inactive plots are listed with their flag");
// cancel (Executive only) -> read-only Project, hidden unless include_cancelled
fails(await rpc("walkin_cancel_project", maint, { p_project_id: projectId, p_expected_version: 2, p_request_id: rid(), p_reason: "x" }), 403, "42501", "access_denied");
fails(await rpc("walkin_cancel_project", full, { p_project_id: projectId, p_expected_version: 2, p_request_id: rid(), p_reason: "x" }), 403, "42501", "access_denied");
const cancelArgs = { p_project_id: projectId, p_expected_version: 2, p_request_id: rid(), p_reason: `synthetic ${run}` };
const cancelled = ok(await rpc("walkin_cancel_project", executive, cancelArgs));
assert.equal(cancelled.status, "cancelled");
assert.equal(countSql(`select count(*) from private.sales_events where action='stock.project.cancel' and detail->>'entity_id'='${projectId}'`), 1);
invalid(await rpc("stock_update_project", maint, { ...upArgs, p_version: 3, p_request_id: rid() }), "project_cancelled");
invalid(await rpc("stock_save_plot", maint, { ...plotArgs, p_name: "late", p_request_id: rid() }), "project_cancelled");
assert.ok(!list(ok0(await rpc("stock_project_options", maint, { p_search: run }))).some(p => p.id === projectId));
const withCancelled = list(ok0(await rpc("stock_project_options", executive, { p_search: run, p_include_cancelled: true })));
assert.equal(withCancelled.find(p => p.id === projectId)?.status, "cancelled");
// audit rows: one per success, none for replays (contract §1)
for (const action of ["stock.project.register", "stock.project.update", "stock.plot.save"]) {
  assert.ok(countSql(`select count(*) from private.sales_events where action='${action}' and detail->>'entity_id' in ('${projectId}','${plot.id}')`) >= 1, action);
}
assert.equal(countSql(`select count(*) from private.sales_events where action='stock.project.register' and detail->>'entity_id'='${projectId}'`), 1, "replay writes no second audit row");

// units and expense categories (Executive only, no version)
const unitArgs = { p_id: null, p_label: `Unit ${run}`, p_is_active: true, p_request_id: rid() };
const unit = ok(await rpc("stock_save_unit", executive, unitArgs));
assert.deepEqual(ok(await rpc("stock_save_unit", executive, unitArgs)), unit);
assert.equal(countSql(`select count(*) from private.stock_units where lower(btrim(label))=lower('Unit ${run}')`), 1);
conflict(await rpc("stock_save_unit", executive, { ...unitArgs, p_label: `Unit ${run} x` }));
fails(await rpc("stock_save_unit", executive, { ...unitArgs, p_label: ` UNIT ${run}`, p_request_id: rid() }), 409, "23505", "duplicate_unit_label");
invalid(await rpc("stock_save_unit", executive, { ...unitArgs, p_label: " ", p_request_id: rid() }), "invalid_unit_label");
fails(await rpc("stock_save_unit", executive, { ...unitArgs, p_id: rid(), p_request_id: rid() }), 403, "42501", "catalog_item_unavailable");
const unit2 = ok(await rpc("stock_save_unit", executive, { p_id: null, p_label: `Unit2 ${run}`, p_is_active: true, p_request_id: rid() }));
const categoryArgs = { p_id: null, p_label: `Category ${run}`, p_is_active: true, p_request_id: rid() };
const category = ok(await rpc("stock_save_expense_category", executive, categoryArgs));
assert.deepEqual(ok(await rpc("stock_save_expense_category", executive, categoryArgs)), category);
assert.equal(countSql(`select count(*) from private.stock_expense_categories where lower(btrim(label))=lower('Category ${run}')`), 1);
conflict(await rpc("stock_save_expense_category", executive, { ...categoryArgs, p_label: `Category ${run} x` }));
fails(await rpc("stock_save_expense_category", executive, { ...categoryArgs, p_label: `category ${run} `, p_request_id: rid() }), 409, "23505", "duplicate_expense_category");
invalid(await rpc("stock_save_expense_category", executive, { ...categoryArgs, p_label: "z".repeat(101), p_request_id: rid() }), "invalid_expense_category");
ok(await rpc("stock_save_expense_category", executive, { ...categoryArgs, p_id: category.id, p_label: `Category ${run} renamed`, p_request_id: rid() }));

// products
const productArgs = { p_id: null, p_name: `Product ${run}`, p_unit_id: unit.id, p_qty_decimals: 2, p_is_active: true, p_version: null, p_request_id: rid() };
const product = ok(await rpc("stock_save_product", maint, productArgs));
assert.equal(product.version, 1);
assert.deepEqual(ok(await rpc("stock_save_product", maint, productArgs)), product);
assert.equal(countSql(`select count(*) from private.stock_products where name='Product ${run}'`), 1, "replay creates no duplicate product");
conflict(await rpc("stock_save_product", maint, { ...productArgs, p_name: `Product ${run} x` }));
invalid(await rpc("stock_save_product", maint, { ...productArgs, p_name: " ", p_request_id: rid() }), "invalid_product");
invalid(await rpc("stock_save_product", maint, { ...productArgs, p_is_active: null, p_request_id: rid() }), "invalid_product");
invalid(await rpc("stock_save_product", maint, { ...productArgs, p_qty_decimals: 4, p_request_id: rid() }), "invalid_qty_decimals");
invalid(await rpc("stock_save_product", maint, { ...productArgs, p_unit_id: rid(), p_request_id: rid() }), "invalid_product_unit");
fails(await rpc("stock_save_product", maint, { ...productArgs, p_id: rid(), p_version: 1, p_request_id: rid() }), 403, "42501", "catalog_item_unavailable");
const productEdit = { ...productArgs, p_id: product.id, p_name: `Product ${run} B`, p_version: 1, p_request_id: rid() };
assert.deepEqual(ok(await rpc("stock_save_product", maint, productEdit)), { id: product.id, version: 2 });
stale(await rpc("stock_save_product", maint, { ...productEdit, p_request_id: rid() }), "stale_product");
// a deactivated unit stays on an existing Product but cannot be picked for a new one
ok(await rpc("stock_save_unit", executive, { p_id: unit.id, p_label: `Unit ${run}`, p_is_active: false, p_request_id: rid() }));
assert.deepEqual(ok(await rpc("stock_save_product", maint, { ...productEdit, p_version: 2, p_name: `Product ${run} C`, p_request_id: rid() })), { id: product.id, version: 3 });
invalid(await rpc("stock_save_product", maint, { ...productArgs, p_name: `Product ${run} N`, p_request_id: rid() }), "invalid_product_unit");
invalid(await rpc("stock_save_product", maint, { ...productEdit, p_version: 3, p_unit_id: rid(), p_request_id: rid() }), "invalid_product_unit");
assert.deepEqual(ok(await rpc("stock_save_product", maint, { ...productEdit, p_version: 3, p_unit_id: unit2.id, p_request_id: rid() })), { id: product.id, version: 4 });

// suppliers
const supplierArgs = { p_id: null, p_name: `Supplier ${run}`, p_tax_id: "1234567890123", p_contact: "Khun A", p_phone: "0000000000",
  p_address: "Local fixture", p_is_active: true, p_version: null, p_request_id: rid() };
const supplier = ok(await rpc("stock_save_supplier", maint, supplierArgs));
assert.equal(supplier.version, 1);
assert.deepEqual(ok(await rpc("stock_save_supplier", maint, supplierArgs)), supplier);
assert.equal(countSql(`select count(*) from private.stock_suppliers where name='Supplier ${run}'`), 1, "replay creates no duplicate supplier");
conflict(await rpc("stock_save_supplier", maint, { ...supplierArgs, p_phone: "1111111111" }));
invalid(await rpc("stock_save_supplier", maint, { ...supplierArgs, p_name: " ", p_request_id: rid() }), "invalid_supplier");
invalid(await rpc("stock_save_supplier", maint, { ...supplierArgs, p_tax_id: "9".repeat(31), p_request_id: rid() }), "invalid_supplier");
fails(await rpc("stock_save_supplier", maint, { ...supplierArgs, p_id: rid(), p_version: 1, p_request_id: rid() }), 403, "42501", "catalog_item_unavailable");
const supplierEdit = { ...supplierArgs, p_id: supplier.id, p_name: `Supplier ${run} B`, p_version: 1, p_request_id: rid() };
assert.deepEqual(ok(await rpc("stock_save_supplier", maint, supplierEdit)), { id: supplier.id, version: 2 });
stale(await rpc("stock_save_supplier", maint, { ...supplierEdit, p_request_id: rid() }), "stale_supplier");
assert.equal(countSql(`select count(*) from private.sales_events where action='stock.supplier.save' and not (detail ? 'tax_id' or detail ? 'phone' or detail ? 'contact' or detail ? 'address') and detail->>'entity_id'='${supplier.id}'`),
  2, "supplier audit rows carry no contact details");

// ---- 7. Shapes the UI expects.
const catalog = ok(await rpc("stock_catalog", maint));
assert.deepEqual(Object.keys(catalog).sort(), ["expense_categories", "products", "suppliers", "units"]);
const units = list(catalog.units);
assert.deepEqual(Object.keys(units[0]).sort(), ["id", "is_active", "label"]);
assert.deepEqual(units.find(x => x.id === unit.id), { id: unit.id, label: `Unit ${run}`, is_active: false });
assert.deepEqual(list(catalog.expense_categories).find(x => x.id === category.id), { id: category.id, label: `Category ${run} renamed`, is_active: true });
assert.ok(list(catalog.expense_categories).some(x => x.label === "ค่าขนส่ง"), "seeded expense category is present");
assert.deepEqual(list(catalog.products).find(x => x.id === product.id),
  { id: product.id, name: `Product ${run} B`, unit_id: unit2.id, qty_decimals: 2, is_active: true, version: 4 });
assert.deepEqual(list(catalog.suppliers).find(x => x.id === supplier.id),
  { id: supplier.id, name: `Supplier ${run} B`, tax_id: "1234567890123", contact: "Khun A", phone: "0000000000", address: "Local fixture", is_active: true, version: 2 });
assert.ok(!/cost|price|amount/.test(JSON.stringify(catalog)), "stock_catalog carries no cost field");
assert.ok(!JSON.stringify(ok0(await rpc("stock_project_options", maint, { p_search: null }))).includes("lead_id"), "Project options never expose Lead fields");
// ---- 8. B8: opening count and Stock settings. Refusals plus one value-preserving VAT save: the settings row and the opening count are permanent singletons on the shared local database,
// so confirm, cut-over and VAT writes are covered by the rolled-back supabase/checks/stock-opening.check.sql, and no draft is saved here.
const openingCalls: [string, Record<string, unknown>][] = [
  ["stock_opening_state", {}],
  ["stock_set_cutover", { p_date: "2026-12-01", p_version: 1, p_request_id: rid() }],
  ["stock_set_vat_rate", { p_rate_bp: 700, p_version: 1, p_request_id: rid() }],
  ["stock_save_opening_draft", { p_id: null, p_version: null, p_lines: [], p_request_id: rid() }],
  ["stock_confirm_opening", { p_id: rid(), p_version: 1, p_replaces_opening_id: null, p_reason: null, p_request_id: rid() }],
];
for (const who of [plain, viewer, full, maint, noview, bare]) {
  for (const [name, args] of openingCalls) denied(await rpc(name, who, args), "executive_required");
}
for (const [name, args] of openingCalls) {
  const anon = await rpc(name, null, args);
  assert.ok([401, 403].includes(anon.status), `${name} anonymous -> ${anon.status}`);
}
const openingState = ok(await rpc("stock_opening_state", executive));
assert.deepEqual(Object.keys(openingState).sort(), ["confirmed", "draft", "last_reversed", "settings"]);
const settingsNow = object(openingState.settings);
assert.deepEqual(Object.keys(settingsNow).sort(), ["cutover_date", "cutover_locked_at", "opening_confirmed_at", "vat_rate_bp", "version"]);
assert.equal(typeof settingsNow.vat_rate_bp, "number");
for (const key of ["confirmed", "draft"]) {
  if (openingState[key] === null) continue;
  assert.deepEqual(Object.keys(object(openingState[key])).sort(),
    ["can_reverse", "confirmed_at", "confirmed_by_name", "id", "line_count", "lines", "number", "pre_vat_total", "reversal_reason", "reversed_at", "reversed_by_name", "vat_total", "version"]);
}
// Executive refusals that write nothing: unknown draft or count, stale settings, bad lines, bad rate.
fails(await rpc("stock_save_opening_draft", executive, { p_id: rid(), p_version: 1, p_lines: [], p_request_id: rid() }), 403, "42501", "opening_unavailable");
fails(await rpc("stock_confirm_opening", executive, { p_id: rid(), p_version: 1, p_replaces_opening_id: null, p_reason: null, p_request_id: rid() }), 403, "42501", "opening_unavailable");
stale(await rpc("stock_set_cutover", executive, { p_date: "2026-12-01", p_version: 0, p_request_id: rid() }), "stale_settings");
stale(await rpc("stock_set_vat_rate", executive, { p_rate_bp: 700, p_version: 0, p_request_id: rid() }), "stale_settings");
invalid(await rpc("stock_set_vat_rate", executive, { p_rate_bp: 10001, p_version: settingsNow.version, p_request_id: rid() }), "invalid_vat_rate");
invalid(await rpc("stock_set_vat_rate", executive, { p_rate_bp: -1, p_version: settingsNow.version, p_request_id: rid() }), "invalid_vat_rate");
invalid(await rpc("stock_set_cutover", executive, { p_date: null, p_version: settingsNow.version, p_request_id: rid() }),
  settingsNow.cutover_locked_at ? "cutover_locked" : "invalid_cutover");
// One real settings write over PostgREST, value unchanged: its sessions load safeupdate, which the rolled-back SQL check cannot
// (an UPDATE without WHERE passed there and failed here). Leaves the rate as it was, a version bump and one audit row.
const vatSaved = object(ok(await rpc("stock_set_vat_rate", executive, { p_rate_bp: settingsNow.vat_rate_bp, p_version: settingsNow.version, p_request_id: rid() })));
assert.equal(vatSaved.version, Number(settingsNow.version) + 1);
const settingsAfter = object(object(ok(await rpc("stock_opening_state", executive))).settings);
assert.equal(settingsAfter.vat_rate_bp, settingsNow.vat_rate_bp);
if (countSql("select count(*) from private.stock_openings where state = 'draft'") === 0) {
  invalid(await rpc("stock_save_opening_draft", executive, { p_id: null, p_version: null, p_lines: { not: "an array" }, p_request_id: rid() }), "invalid_opening_lines");
  assert.equal(countSql("select count(*) from private.stock_openings where state = 'draft'"), 0, "a refused save must not leave a draft");
}

// ---- 9. B5a: purchase bills. Every write RPC (save, delete, confirm) is called here at least once: PostgREST sessions load safeupdate, which the
// rolled-back supabase/checks/stock-bills.check.sql cannot catch. Run-suffixed synthetic rows stay in the local DB (no deletes; audit rows are permanent).
const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Bangkok" });
const billUnit = ok(await rpc("stock_save_unit", executive, { p_id: null, p_label: `Bill unit ${run}`, p_is_active: true, p_request_id: rid() }));
const billProduct = ok(await rpc("stock_save_product", maint, { p_id: null, p_name: `Bill product ${run}`, p_unit_id: billUnit.id, p_qty_decimals: 0, p_is_active: true, p_version: null, p_request_id: rid() }));
const billSupplier = ok(await rpc("stock_save_supplier", maint, { p_id: null, p_name: `Bill supplier ${run}`, p_tax_id: null, p_contact: null, p_phone: null, p_address: null, p_is_active: true, p_version: null, p_request_id: rid() }));
const billProject = ok(await rpc("stock_register_project", maint, { p_site_name: `Bill site ${run}`, p_location: null, p_request_id: rid() }));
const billPlot = ok(await rpc("stock_save_plot", maint, { p_project_id: billProject.id, p_plot_id: null, p_name: `Bill plot ${run}`, p_is_active: true, p_request_id: rid() }));
const transport = list(ok(await rpc("stock_catalog", maint)).expense_categories).find(x => x.label === "ค่าขนส่ง");
assert.ok(transport, "seeded transport category");
const billNo = `B-${run}`;
const header = (invoice: string, no = billNo) => ({ supplier_id: billSupplier.id, supplier_bill_no: no, bill_date: today, vat_mode: "added", invoice_vat_cents: invoice });
const billLines = [
  { kind: "material", product_id: billProduct.id, quantity: "5", unit_price_centi: "2000000" },
  { kind: "material", product_id: billProduct.id, quantity: "2", unit_price_centi: "1500000", project_id: billProject.id, plot_id: billPlot.id },
  { kind: "expense", expense_category_id: transport.id, quantity: "1", unit_price_centi: "1000000" },
  { kind: "discount", discount_cents: "5000" },
];
// grant dependency over HTTP
await setGrants(bare, ["stock.view", "stock.receive"]);
denied(await rpc("stock_save_bill_draft", bare, { p_id: null, p_version: null, p_header: header("0"), p_lines: billLines.slice(0, 1), p_request_id: rid() }));
await setGrants(bare, ["stock.view", "stock.receive", "stock.cost_view"]);
denied(await rpc("stock_save_bill_draft", bare, { p_id: null, p_version: null, p_header: header("0"), p_lines: billLines.slice(1, 2), p_request_id: rid() }));
for (const who of [plain, viewer]) denied(await rpc("stock_save_bill_draft", who, { p_id: null, p_version: null, p_header: header("0"), p_lines: [], p_request_id: rid() }));
// a warehouse-only draft by the no-issue actor, then delete it (delete RPC over HTTP, replay-safe)
const scratch = ok(await rpc("stock_save_bill_draft", bare, { p_id: null, p_version: null, p_header: header("0", `${billNo}-scratch`), p_lines: billLines.slice(0, 1), p_request_id: rid() }));
assert.equal(scratch.version, 1);
stale(await rpc("stock_delete_bill_draft", bare, { p_id: scratch.id, p_version: 9, p_request_id: rid() }), "stale_bill");
const deleteArgs = { p_id: scratch.id, p_version: 1, p_request_id: rid() };
assert.deepEqual(ok(await rpc("stock_delete_bill_draft", bare, deleteArgs)), { id: scratch.id });
assert.deepEqual(ok(await rpc("stock_delete_bill_draft", bare, deleteArgs)), { id: scratch.id }, "delete replay");
assert.equal(countSql(`select count(*) from private.stock_bills where id='${scratch.id}'`), 0);
// the full actor saves, reads the computed VAT, then saves again with it as the invoice VAT (update path)
const draft = ok(await rpc("stock_save_bill_draft", full, { p_id: null, p_version: null, p_header: header("0"), p_lines: billLines, p_request_id: rid() }));
const firstRead = object(ok(await rpc("stock_bill", full, { p_id: draft.id })));
assert.equal(firstRead.state, "draft");
const computed = String(object(firstRead.totals).computed_vat_cents);
const saveArgs = { p_id: draft.id, p_version: draft.version, p_header: header(computed), p_lines: billLines, p_request_id: rid() };
const saved = ok(await rpc("stock_save_bill_draft", full, saveArgs));
assert.equal(saved.version, 2);
assert.deepEqual(ok(await rpc("stock_save_bill_draft", full, saveArgs)), saved, "save replay");
stale(await rpc("stock_save_bill_draft", full, { ...saveArgs, p_request_id: rid() }), "stale_bill");
// shapes the screens read; no amounts for a stock.view-only actor
const bill = object(ok(await rpc("stock_bill", full, { p_id: draft.id })));
for (const key of ["id", "number", "version", "state", "bill_date", "supplier_id", "supplier_name", "supplier_bill_no", "vat_mode", "vat_rate_bp",
  "invoice_vat_cents", "lines", "totals", "effects", "cutover_date"]) assert.ok(key in bill, `stock_bill carries ${key}`);
assert.equal(list(bill.lines).length, 4);
assert.equal(object(bill.totals).difference_cents, "0");
const plainBill = object(ok(await rpc("stock_bill", viewer, { p_id: draft.id })));
assert.equal(plainBill.totals, null);
assert.ok(!("invoice_vat_cents" in plainBill) && list(plainBill.lines).every(l => !("unit_price_centi" in l) && !("pre_vat_cents" in l)), "no amounts without cost_view");
const listFull = object(ok(await rpc("stock_bills", full, { p_month: null, p_search: run, p_supplier_id: billSupplier.id })));
assert.deepEqual(Object.keys(listFull).sort(), ["bills", "opening_confirmed"]);
assert.equal(listFull.opening_confirmed, true, "the local DB needs a confirmed opening for the bill checks");
const entry = list(listFull.bills).find(b => b.id === draft.id);
assert.ok(entry && entry.state === "draft" && "total_cents" in entry);
const listView = list(object(ok(await rpc("stock_bills", viewer, { p_month: null, p_search: run, p_supplier_id: null }))).bills);
assert.ok(listView.length >= 1 && listView.every(b => !("total_cents" in b)), "list without cost_view has no totals");
// helper RPCs
assert.equal(ok0(await rpc("stock_supplier_vat_default", full, { p_supplier_id: billSupplier.id })), null);
assert.deepEqual(ok0(await rpc("stock_check_duplicate", full, { p_supplier_id: billSupplier.id, p_supplier_bill_no: billNo })), []);
denied(await rpc("stock_check_duplicate", viewer, { p_supplier_id: billSupplier.id, p_supplier_bill_no: billNo }));
// confirm: refused for a view-only actor and a missing issue grant, then done by the full actor
denied(await rpc("stock_confirm_bill", viewer, { p_id: draft.id, p_version: 2, p_acknowledge_duplicate: false, p_late_reason: null, p_overrides: [], p_request_id: rid() }));
denied(await rpc("stock_confirm_bill", bare, { p_id: draft.id, p_version: 2, p_acknowledge_duplicate: false, p_late_reason: null, p_overrides: [], p_request_id: rid() }));
stale(await rpc("stock_confirm_bill", full, { p_id: draft.id, p_version: 1, p_acknowledge_duplicate: false, p_late_reason: null, p_overrides: [], p_request_id: rid() }), "stale_bill");
const confirmArgs = { p_id: draft.id, p_version: 2, p_acknowledge_duplicate: false, p_late_reason: null, p_overrides: [], p_request_id: rid() };
const confirmed = ok(await rpc("stock_confirm_bill", full, confirmArgs));
assert.match(String(confirmed.number), /^BKP-PB\d{2}-\d{4,}$/);
assert.deepEqual(ok(await rpc("stock_confirm_bill", full, confirmArgs)), confirmed, "confirm replay");
const after = object(ok(await rpc("stock_bill", full, { p_id: draft.id })));
assert.equal(after.state, "confirmed");
const effects = object(after.effects);
const slips = list(effects.slips);
assert.equal(slips.length, 1);
assert.match(String(slips[0].number), /^BKP-RQ\d{2}-\d{4,}$/);
assert.equal(list(effects.lots).length, 2, "one Lot per material line");
assert.equal(countSql(`select count(*) from private.stock_cost_rows where bill_id='${draft.id}'`), 3, "Project material, expense and discount cost rows");
assert.equal(countSql(`select count(*) from private.stock_lots lo join private.stock_bill_lines l on l.id=lo.bill_line_id where l.bill_id='${draft.id}' and lo.open_qty=0`), 1, "the Project Lot is fully issued");
invalid(await rpc("stock_delete_bill_draft", full, { p_id: draft.id, p_version: 3, p_request_id: rid() }), "bill_not_draft");
const vatDefault = object(ok(await rpc("stock_supplier_vat_default", full, { p_supplier_id: billSupplier.id })));
assert.equal(vatDefault.vat_mode, "added");
const dup = list(ok0(await rpc("stock_check_duplicate", full, { p_supplier_id: billSupplier.id, p_supplier_bill_no: ` ${billNo.toLowerCase()} ` })));
assert.equal(dup.length, 1);

// ---- 10. B5b: bill attachments. Objects go through the Storage REST API with each actor's JWT (policy check); detach is an UPDATE, so calling it
// here over PostgREST proves the safeupdate WHERE. Objects and links stay in the local DB (users cannot delete them).
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const storageUrl = `${local.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object`;
const storageHeaders = (user: Actor) => ({ apikey: local.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${user.token}` });
const filePath = (billId: unknown) => `${billId}/bill/${randomUUID()}.png`;
const upload = (user: Actor, path: string) => fetch(`${storageUrl}/stock-evidence/${path}`, {
  method: "POST", headers: { ...storageHeaders(user), "Content-Type": "image/png" }, body: png, signal: AbortSignal.timeout(10000),
});
const download = (user: Actor, path: string) => fetch(`${storageUrl}/authenticated/stock-evidence/${path}`, { headers: storageHeaders(user), signal: AbortSignal.timeout(10000) });
const attach = (user: Actor, billId: unknown, path: string, requestId = rid()) => rpc("stock_attach_bill_file", user, { p_bill_id: billId, p_path: path, p_request_id: requestId });
const detach = (user: Actor, fileId: unknown, reason: string | null, requestId = rid()) => rpc("stock_detach_bill_file", user, { p_file_id: fileId, p_reason: reason, p_request_id: requestId });
const billFiles = async (user: Actor, billId: unknown) => object(ok(await rpc("stock_bill", user, { p_id: billId })));

for (const key of ["files", "can_attach", "can_detach"]) assert.ok(key in bill, `stock_bill carries ${key}`);
const fileDraft = ok(await rpc("stock_save_bill_draft", full, { p_id: null, p_version: null, p_header: header("0", `${billNo}-files`), p_lines: billLines.slice(0, 1), p_request_id: rid() }));
const pathA = filePath(fileDraft.id);
// storage policy: a role without stock.receive (or without stock.cost_view) cannot upload; an anonymous caller cannot either
for (const who of [maint, viewer, plain]) assert.ok(!(await upload(who, pathA)).ok, "upload without receive + cost_view must be refused");
const anonUpload = await fetch(`${storageUrl}/stock-evidence/${pathA}`, { method: "POST", headers: { apikey: local.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, "Content-Type": "image/png" }, body: png, signal: AbortSignal.timeout(10000) });
assert.ok(!anonUpload.ok, "anonymous upload must be refused");
assert.ok(!(await upload(full, `${fileDraft.id}/bill/not-a-uuid.png`)).ok, "a path outside <bill>/bill/<uuid>.<ext> must be refused");
assert.ok(!(await upload(full, filePath(randomUUID()))).ok, "upload for an unknown bill must be refused");
const uploaded = await upload(full, pathA);
assert.equal(uploaded.status, 200, await uploaded.text());
assert.equal(countSql(`select count(*) from storage.objects where bucket_id='stock-evidence' and name='${pathA}'`), 1);
// attach: refused for no cost_view and no receive; refused for a path with no object; works for the full actor; replay-safe
denied(await attach(viewer, fileDraft.id, pathA));
denied(await attach(maint, fileDraft.id, pathA));
invalid(await attach(full, fileDraft.id, filePath(fileDraft.id)), "evidence_required");
const attachReq = rid();
const attached = ok(await attach(full, fileDraft.id, pathA, attachReq));
assert.deepEqual(ok(await attach(full, fileDraft.id, pathA, attachReq)), attached, "attach replay");
invalid(await attach(full, fileDraft.id, pathA), "file_already_attached");
const withFile = await billFiles(full, fileDraft.id);
assert.equal(list(withFile.files).length, 1);
assert.equal(list(withFile.files)[0].id, attached.id);
assert.equal(list(withFile.files)[0].mime, "image/png");
assert.equal(list(withFile.files)[0].size_bytes, png.length);
assert.equal(withFile.can_attach, true);
assert.equal(withFile.can_detach, true);
assert.equal(withFile.version, 1, "attach does not change the bill version");
// read: full downloads the same bytes; a role without cost_view cannot download or see the list
const got = await download(full, pathA);
assert.equal(got.status, 200);
assert.ok(Buffer.from(await got.arrayBuffer()).equals(png));
for (const who of [viewer, plain]) assert.ok(!(await download(who, pathA)).ok, "download without cost_view must be refused");
assert.deepEqual((await billFiles(viewer, fileDraft.id)).files, []);
// detach on a draft over PostgREST (safeupdate needs the WHERE): no reason needed, then it leaves the list, the object stays
denied(await detach(viewer, attached.id, null));
denied(await detach(maint, attached.id, null));
invalid(await detach(full, attached.id, "x".repeat(501)), "invalid_reason");
const detachReq = rid();
assert.deepEqual(ok(await detach(full, attached.id, null, detachReq)), { id: attached.id });
assert.deepEqual(ok(await detach(full, attached.id, null, detachReq)), { id: attached.id }, "detach replay");
invalid(await detach(full, attached.id, null), "file_already_detached");
assert.deepEqual((await billFiles(full, fileDraft.id)).files, []);
assert.equal(countSql(`select count(*) from private.stock_bill_files where id='${attached.id}' and detached_at is not null`), 1);
assert.equal((await download(full, pathA)).status, 200, "the object stays in storage after detach");
// a confirmed bill takes a file too; only an Executive detaches it, and with a reason
const pathB = filePath(draft.id);
assert.equal((await upload(full, pathB)).status, 200);
const attachedB = ok(await attach(full, draft.id, pathB));
const confirmedFiles = await billFiles(full, draft.id);
assert.equal(confirmedFiles.can_attach, true);
assert.equal(confirmedFiles.can_detach, false);
fails(await detach(full, attachedB.id, "wrong photo"), 403, "42501", "executive_required");
invalid(await detach(executive, attachedB.id, null), "invalid_reason");
invalid(await detach(executive, attachedB.id, "   "), "invalid_reason");
assert.deepEqual(ok(await detach(executive, attachedB.id, "wrong photo")), { id: attachedB.id });
assert.deepEqual((await billFiles(full, draft.id)).files, []);
assert.equal(countSql(`select count(*) from private.sales_events where action in ('stock.bill.file.attach','stock.bill.file.detach') and detail->>'file_id' in ('${attached.id}','${attachedB.id}')`), 4);

// ---- 11. B6: warehouse issue. stock_issue updates Lots (safeupdate needs the WHERE), so it is called here over PostgREST; the rolled-back
// supabase/checks/stock-issue.check.sql covers money and FIFO. Two concurrent issues for the last unit prove the Lot lock. Rows stay in the local DB.
const issueLine = (productId: unknown, quantity: string, lotId?: string) => ({ product_id: productId, quantity, ...(lotId ? { lot_id: lotId } : {}) });
const issue = (user: Actor, lines: unknown[], projectId: unknown = billProject.id, plotId: unknown = billPlot.id, note: string | null = null, requestId = rid()) =>
  rpc("stock_issue", user, { p_project_id: projectId, p_plot_id: plotId, p_note: note, p_lines: lines, p_request_id: requestId });
// refusals: no stock.issue (view-only, view+cost_view, no grant), anonymous
for (const who of [plain, viewer, bare]) denied(await issue(who, [issueLine(billProduct.id, "1")]));
const anonIssue = await issue(null as unknown as Actor, [issueLine(billProduct.id, "1")]);
assert.ok([401, 403].includes(anonIssue.status), `stock_issue anonymous -> ${anonIssue.status}`);
// the bill of section 9 left 5 pieces of billProduct in the warehouse: issue 2 to the Project and plot, with a note
const issueArgs = { lines: [issueLine(billProduct.id, "2")], note: "  for the foundation  " };
const issueRequest = rid();
const issued = ok(await issue(full, issueArgs.lines, billProject.id, billPlot.id, issueArgs.note, issueRequest));
assert.match(String(issued.number), /^BKP-RQ\d{2}-\d{4,}$/);
assert.deepEqual(ok(await issue(full, issueArgs.lines, billProject.id, billPlot.id, issueArgs.note, issueRequest)), issued, "issue replay");
assert.equal(countSql(`select count(*) from private.stock_slips where id='${issued.id}'`), 1, "replay did not issue twice");
assert.equal(countSql(`select sum(open_qty) from private.stock_lots where product_id='${billProduct.id}'`), 3);
assert.equal(countSql(`select count(*) from private.stock_cost_rows cr join private.stock_slip_lines sl on sl.id=cr.slip_line_id where sl.slip_id='${issued.id}'
  and cr.project_id='${billProject.id}' and cr.plot_id='${billPlot.id}' and cr.kind='material_stock' and cr.pre_vat_cents=sl.pre_vat_cents and cr.vat_cents=sl.vat_cents`), 1);
assert.equal(countSql(`select count(*) from private.sales_events where action='stock.issue' and detail->>'entity_id'='${issued.id}'`), 1);
invalid(await issue(full, issueArgs.lines, billProject.id, billPlot.id, "another note", issueRequest), "request_conflict");
invalid(await issue(full, [issueLine(billProduct.id, "4")]), "insufficient_stock");
invalid(await issue(full, [issueLine(billProduct.id, "1.5")]), "invalid_quantity");
invalid(await issue(full, [issueLine(billProduct.id, "1"), issueLine(billProduct.id, "1")]), "duplicate_product");
invalid(await issue(full, [issueLine(billProduct.id, "1")], billProject.id, rid()), "invalid_plot");
fails(await issue(full, [issueLine(billProduct.id, "1")], rid()), 403, "42501", "project_unavailable");
assert.equal(countSql(`select sum(open_qty) from private.stock_lots where product_id='${billProduct.id}'`), 3, "refused issues took nothing");
// reads: the slip, with and without cost; on-hand and open Lots without cost_view carry no value
const slipFull = object(ok(await rpc("stock_slip", full, { p_id: issued.id })));
assert.equal(slipFull.source, "issue");
assert.equal(slipFull.note, "for the foundation");
assert.ok(object(slipFull.totals).pre_vat_cents && list(slipFull.lines).length === 1);
const slipView = object(ok(await rpc("stock_slip", viewer, { p_id: issued.id })));
assert.ok(!("totals" in slipView) && list(slipView.lines).every(l => !("pre_vat_cents" in l) && !("vat_cents" in l)), "slip without cost_view has no amounts");
fails(await rpc("stock_slip", viewer, { p_id: rid() }), 403, "42501", "slip_unavailable");
denied(await rpc("stock_slip", plain, { p_id: issued.id }));
denied(await rpc("stock_on_hand", plain, { p_search: null, p_in_stock: null, p_limit: null, p_offset: null }));
denied(await rpc("stock_open_lots", plain, { p_product_id: null }));
const hand = object(ok(await rpc("stock_on_hand", viewer, { p_search: `Bill product ${run}`, p_in_stock: true, p_limit: 10, p_offset: 0 })));
assert.equal(hand.total_count, 1);
assert.ok(hand.total_value_pre_vat_cents == null, "no warehouse value without cost_view");
const handRow = list(hand.rows)[0];
assert.equal(handRow.qty, "3.000");
assert.ok(handRow.value_pre_vat_cents == null, "no row value without cost_view");
const handFull = list(object(ok(await rpc("stock_on_hand", full, { p_search: `Bill product ${run}`, p_in_stock: true, p_limit: 10, p_offset: 0 }))).rows)[0];
assert.ok(typeof handFull.value_pre_vat_cents === "string" && Number(handFull.value_pre_vat_cents) > 0);
const lotsView = list(ok0(await rpc("stock_open_lots", viewer, { p_product_id: billProduct.id })));
assert.ok(lotsView.length === 1 && lotsView.every(l => l.unit_cost_pre_vat_cents == null));
// last unit: a product with one piece in the warehouse, two issuers at once
const raceProduct = ok(await rpc("stock_save_product", maint, { p_id: null, p_name: `Race product ${run}`, p_unit_id: billUnit.id, p_qty_decimals: 0, p_is_active: true, p_version: null, p_request_id: rid() }));
const raceDraft = ok(await rpc("stock_save_bill_draft", full, { p_id: null, p_version: null, p_request_id: rid(),
  p_header: { supplier_id: billSupplier.id, supplier_bill_no: `R-${run}`, bill_date: today, vat_mode: "none", invoice_vat_cents: "0" },
  p_lines: [{ kind: "material", product_id: raceProduct.id, quantity: "1", unit_price_centi: "1000000" }] }));
ok(await rpc("stock_confirm_bill", full, { p_id: raceDraft.id, p_version: raceDraft.version, p_acknowledge_duplicate: false, p_late_reason: null, p_overrides: [], p_request_id: rid() }));
assert.equal(countSql(`select sum(open_qty) from private.stock_lots where product_id='${raceProduct.id}'`), 1);
const race = await Promise.all([issue(full, [issueLine(raceProduct.id, "1")]), issue(executive, [issueLine(raceProduct.id, "1")])]);
assert.equal(race.filter(r => r.status === 200).length, 1, `exactly one issuer wins: ${JSON.stringify(race.map(r => r.body))}`);
const loser = race.find(r => r.status !== 200)!;
invalid(loser, "insufficient_stock");
assert.equal(countSql(`select sum(open_qty) from private.stock_lots where product_id='${raceProduct.id}'`), 0, "the Lot is empty, not negative");
assert.equal(countSql(`select count(*) from private.stock_slip_lines where product_id='${raceProduct.id}'`), 1, "one slip line for the winner");
assert.equal(countSql("select count(*) from private.stock_lots where open_qty < 0 or open_pre_vat_cents < 0 or open_vat_cents < 0"), 0);

// ---- 12. B7: reversals. Each reversal updates Lots, slips, bills and inserts cost rows, so it is called here over PostgREST (safeupdate needs the WHERE);
// stock-reversals.check.sql covers the money and the opening count in a rolled-back transaction. The in-force opening count is NOT reversed here
// (it would stop bills for everyone on the shared local DB). Reversed rows stay in the local DB (no deletes; audit rows are permanent).
const reverseIssue = (user: Actor | null, id: unknown, reason: string | null, requestId = rid()) => rpc("stock_reverse_issue", user as Actor, { p_slip_id: id, p_reason: reason, p_request_id: requestId });
const reverseBill = (user: Actor | null, id: unknown, reason: string | null, requestId = rid()) => rpc("stock_reverse_bill", user as Actor, { p_bill_id: id, p_reason: reason, p_request_id: requestId });
const reverseOpening = (user: Actor | null, id: unknown, reason: string | null, requestId = rid()) => rpc("stock_reverse_opening", user as Actor, { p_opening_id: id, p_reason: reason, p_request_id: requestId });
const openQty = () => countSql(`select sum(open_qty) from private.stock_lots where product_id='${billProduct.id}'`);
// refusals: every non-Executive (even with every Stock grant), anonymous, bad reason
for (const who of [full, maint, viewer, plain, bare]) {
  fails(await reverseIssue(who, issued.id, "no"), 403, "42501", "executive_required");
  fails(await reverseBill(who, draft.id, "no"), 403, "42501", "executive_required");
  fails(await reverseOpening(who, rid(), "no"), 403, "42501", "executive_required");
}
for (const call of [reverseIssue, reverseBill, reverseOpening]) assert.ok([401, 403].includes((await call(null, rid(), "no")).status), "anonymous reversal refused");
invalid(await reverseIssue(executive, issued.id, null), "invalid_reason");
invalid(await reverseIssue(executive, issued.id, "   "), "invalid_reason");
invalid(await reverseIssue(executive, issued.id, "x".repeat(501)), "invalid_reason");
fails(await reverseIssue(executive, rid(), "x"), 403, "42501", "slip_unavailable");
fails(await reverseBill(executive, rid(), "x"), 403, "42501", "bill_unavailable");
fails(await reverseOpening(executive, rid(), "x"), 403, "42501", "opening_unavailable");
assert.equal(openQty(), 3, "refused reversals changed nothing");
// a bill's auto slip goes with its bill
const autoSlip = list(object(ok(await rpc("stock_bill", executive, { p_id: draft.id })).effects).slips)[0];
invalid(await reverseIssue(executive, autoSlip.id, "x"), "auto_slip_with_bill");
assert.equal(object(ok(await rpc("stock_slip", executive, { p_id: autoSlip.id }))).can_reverse, false);
assert.equal(object(ok(await rpc("stock_slip", executive, { p_id: issued.id }))).can_reverse, true);
assert.equal(object(ok(await rpc("stock_slip", full, { p_id: issued.id }))).can_reverse, false, "only the Executive sees the button");
// two concurrent reversals of one slip: the slip lock lets exactly one through, the other sees it reversed
const second = ok(await issue(full, [issueLine(billProduct.id, "1")]));
assert.equal(openQty(), 2);
const raceReverse = await Promise.all([reverseIssue(executive, second.id, "race a"), reverseIssue(executive, second.id, "race b")]);
assert.equal(raceReverse.filter(r => r.status === 200).length, 1, `exactly one reversal wins: ${JSON.stringify(raceReverse.map(r => r.body))}`);
invalid(raceReverse.find(r => r.status !== 200)!, "already_reversed");
assert.equal(openQty(), 3, "the Lot got the piece back once, not twice");
assert.equal(countSql(`select count(*) from private.stock_cost_rows cr join private.stock_slip_lines sl on sl.id=cr.slip_line_id where sl.slip_id='${second.id}'`), 2, "one original and one negative row");
// the bill cannot go while the first issue draws on its Lot; the slip number and id come back for the page
const blocked = await reverseBill(executive, draft.id, "wrong supplier");
assert.equal(blocked.status, 400, JSON.stringify(blocked.body));
const blockedBody = object(blocked.body);
assert.equal(blockedBody.message, "dependent_issues");
assert.equal(blockedBody.details, issued.number);
assert.equal(blockedBody.hint, issued.id);
assert.equal(countSql(`select count(*) from private.stock_bills where id='${draft.id}' and reversed_at is not null`), 0);
// reverse the issue (replay-safe, same request id returns the same answer, a changed reason conflicts)
const reverseReq = rid();
const reversedIssue = ok(await reverseIssue(executive, issued.id, " mistake ", reverseReq));
assert.equal(reversedIssue.id, issued.id);
assert.deepEqual(ok(await reverseIssue(executive, issued.id, " mistake ", reverseReq)), reversedIssue, "reversal replay");
invalid(await reverseIssue(executive, issued.id, "other reason", reverseReq), "request_conflict");
invalid(await reverseIssue(executive, issued.id, "again"), "already_reversed");
assert.equal(openQty(), 5, "the issued 2 pieces are back in their Lot");
const slipAfter = object(ok(await rpc("stock_slip", executive, { p_id: issued.id })));
assert.equal(slipAfter.reversal_reason, "mistake");
assert.equal(slipAfter.can_reverse, false);
assert.equal(countSql(`select count(*) from private.sales_events where action='stock.issue.reverse' and detail->>'entity_id' in ('${issued.id}','${second.id}')`), 2);
// now the bill: auto slip, Lots and every cost row (material, expense, discount, auto-slip material) go together
const billReq = rid();
const reversedBill = ok(await reverseBill(executive, draft.id, "wrong supplier", billReq));
assert.equal(reversedBill.id, draft.id);
assert.deepEqual(ok(await reverseBill(executive, draft.id, "wrong supplier", billReq)), reversedBill, "bill reversal replay");
invalid(await reverseBill(executive, draft.id, "again"), "already_reversed");
assert.equal(countSql(`select coalesce(sum(pre_vat_cents),0)+coalesce(sum(vat_cents),0) from private.stock_cost_rows where bill_id='${draft.id}'`), 0, "the bill's cost rows net to zero");
assert.equal(countSql(`select count(*) from private.stock_cost_rows where bill_id='${draft.id}'`), 6, "3 originals and 3 negations");
assert.equal(countSql(`select count(distinct reverses_id) from private.stock_cost_rows where bill_id='${draft.id}' and reverses_id is not null`), 3, "each original negated once");
assert.equal(countSql(`select count(*) from private.stock_lots lo join private.stock_bill_lines l on l.id=lo.bill_line_id where l.bill_id='${draft.id}' and (lo.open_qty<>0 or lo.open_pre_vat_cents<>0 or lo.open_vat_cents<>0)`), 0);
assert.equal(countSql(`select count(*) from private.stock_slips where bill_id='${draft.id}' and reversed_at is not null and reversal_reason='wrong supplier'`), 1);
assert.equal(countSql(`select coalesce(sum(cr.pre_vat_cents),0)+coalesce(sum(cr.vat_cents),0) from private.stock_cost_rows cr
  where cr.bill_id='${draft.id}' or cr.slip_line_id in (select id from private.stock_slip_lines where slip_id in ('${issued.id}','${second.id}'))`), 0, "bill and both issues net to zero");
const billAfter = object(ok(await rpc("stock_bill", full, { p_id: draft.id })));
assert.equal(billAfter.state, "reversed");
assert.equal(billAfter.reversal_reason, "wrong supplier");
assert.equal(billAfter.can_reverse, false);
assert.equal(billAfter.can_attach, false);
invalid(await attach(full, draft.id, filePath(draft.id)), "bill_reversed");
const listAfter = list(object(ok(await rpc("stock_bills", full, { p_month: null, p_search: run, p_supplier_id: billSupplier.id }))).bills).find(b => b.id === draft.id);
assert.ok(listAfter && listAfter.state === "reversed" && listAfter.reversed_at);
assert.equal(list(ok0(await rpc("stock_check_duplicate", full, { p_supplier_id: billSupplier.id, p_supplier_bill_no: billNo }))).length, 0, "the same supplier bill number confirms again without a duplicate warning");

// ---- 13. B9: Work Queue. Read only: nothing is written and nothing to clean. Live rows depend on the shared DB, so only the shape is checked.
exec403(await rpc("stock_work_queue", full));
assert.ok([401, 403].includes((await rpc("stock_work_queue", null)).status), "stock_work_queue anonymous is refused");
const queue = object(ok(await rpc("stock_work_queue", executive)));
const queueBills = list(queue.bills);
assert.ok(Number(queue.total_bills) >= queueBills.length && queueBills.length <= 20, "total_bills counts every bill, at most 20 are listed");
for (const b of queueBills) {
  assert.ok(typeof b.id === "string" && typeof b.number === "string" && b.confirmed_at && Number(b.days) >= 14, "queue bill header");
  const lines = list(b.lines);
  assert.ok(lines.length > 0 && lines.every(l => l.product_id && l.product_name && l.unit && Number(l.open_qty) > 0 && l.qty_decimals !== undefined), "queue lines");
}
assert.deepEqual(queueBills.map(b => b.confirmed_at), queueBills.map(b => b.confirmed_at).sort(), "oldest first");

// ---- 14. B10: Project cost view. Read only: nothing is written. The live Project is the one of section 9, so only the shape and the permissions are checked.
const costProject = String(object(billProject).id);
denied(await rpc("stock_project_cost", viewer, { p_project_id: costProject }));
denied(await rpc("stock_project_cost", plain, { p_project_id: costProject }));
assert.ok([401, 403].includes((await rpc("stock_project_cost", null, { p_project_id: costProject })).status), "stock_project_cost anonymous is refused");
denied(await rpc("stock_project_documents", plain, { p_project_id: costProject }));
const projectCost = object(ok(await rpc("stock_project_cost", executive, { p_project_id: costProject })));
const costTotals = object(projectCost.totals);
for (const key of ["labour_cents", "material_cents", "other_cents", "expense_cents", "discount_cents", "pre_vat_cents", "vat_cents", "paid_cents"]) assert.match(String(costTotals[key]), /^-?\d+$/, `totals.${key} is a digit string`);
assert.equal(BigInt(String(costTotals.paid_cents)), BigInt(String(costTotals.pre_vat_cents)) + BigInt(String(costTotals.vat_cents)), "paid = pre-VAT + VAT");
assert.equal(BigInt(String(costTotals.pre_vat_cents)), BigInt(String(costTotals.labour_cents)) + BigInt(String(costTotals.material_cents)) + BigInt(String(costTotals.other_cents)) + BigInt(String(costTotals.discount_cents)), "pre-VAT = labour + material + other + discount");
const costPlots = list(projectCost.plots);
assert.equal(costPlots.reduce((sum, p) => sum + BigInt(String(p.pre_vat_cents)), BigInt(0)), BigInt(String(costTotals.pre_vat_cents)), "plots add up to the Project total");
const costRows = list(projectCost.rows);
assert.ok(costRows.length <= 200 && Number(projectCost.row_count) >= costRows.length, "at most 200 rows listed, row_count covers every listed row");
assert.ok(costRows.every(r => (r.doc_kind === "issue" || r.doc_kind === "bill") && r.doc_id && r.doc_number && ["material", "expense", "discount"].includes(String(r.category))), "row shape");
assert.deepEqual(costRows.map(r => r.created_at), costRows.map(r => r.created_at).sort().reverse(), "newest first");
assert.ok(object(ok(await rpc("stock_project_cost", full, { p_project_id: costProject }))).totals, "cost_view user reads the cost");
const costDocs = list(ok0(await rpc("stock_project_documents", viewer, { p_project_id: costProject })));
assert.ok(costDocs.every(d => (d.doc_kind === "issue" || d.doc_kind === "bill") && d.id && d.number && d.date && Array.isArray(d.plot_names) && typeof d.reversed === "boolean"), "documents shape");
assert.ok(!JSON.stringify(costDocs).includes("cents"), "documents carry no amounts");
assert.equal(costDocs.length, list(ok0(await rpc("stock_project_documents", executive, { p_project_id: costProject }))).length, "view-only sees the same documents");

// ---- 15. B16: legacy picker. Import and skip write and update rows, so they run over PostgREST (safeupdate needs the WHERE). The staging rows are invented and
// made per run; every one ends imported or skipped, so none is left in the default "undecided" list.
const legKey = `HTTPLEG-${run}`;
sql(`insert into private.stock_legacy_items (kind, legacy_id, name, unit_label, times_bought, last_bought, last_price_centi, dup_group) values
  ('product', '${legKey}-A', 'Legacy check ${run} alpha', 'Legacy unit ${run}', 9, '2026-01-02', 99000, null),
  ('product', '${legKey}-B', 'Legacy check ${run} beta', ' legacy UNIT ${run.toUpperCase()} ', 8, '2026-01-03', null, null),
  ('product', '${legKey}-C', 'Legacy check ${run} gamma', 'Legacy unit ${run}', 1, null, null, null),
  ('product', '${legKey}-D1', 'Legacy check ${run} dup', 'Legacy unit ${run}', 4, null, null, '${legKey}-G'),
  ('product', '${legKey}-D2', 'Legacy check ${run} dup', 'Legacy unit ${run}', 3, null, null, '${legKey}-G');
  insert into private.stock_legacy_items (kind, legacy_id, name, times_bought, total_cents, tax_id, phone) values
  ('supplier', '${legKey}-S', 'Legacy check ${run} supplier', 2, 12345, '9990000${run.slice(0, 6).replace(/\D/g, "0")}', '0800000000');`);
const legId = (suffix: string) => sql(`select id from private.stock_legacy_items where kind = '${suffix === "S" ? "supplier" : "product"}' and legacy_id = '${legKey}-${suffix}'`);
const [legA, legB, legC, legD1, legD2, legS] = ["A", "B", "C", "D1", "D2", "S"].map(legId);
const legList = (user: Actor, kind: string, extra: Record<string, unknown> = {}) =>
  rpc("stock_legacy_items", user, { p_kind: kind, p_search: run, p_status: "all", p_sort: "most_bought", p_limit: 50, p_offset: 0, ...extra });
const legImport = (user: Actor, kind: string, ids: string[], request = rid()) => rpc("stock_legacy_import", user, { p_kind: kind, p_ids: ids, p_request_id: request });
const legSkip = (user: Actor, kind: string, ids: string[], skip: boolean) => rpc("stock_legacy_skip", user, { p_kind: kind, p_ids: ids, p_skip: skip, p_request_id: rid() });

for (const [name, args] of [["stock_legacy_items", { p_kind: "product", p_search: null, p_status: null, p_sort: null, p_limit: null, p_offset: null }],
  ["stock_legacy_import", { p_kind: "product", p_ids: [legA], p_request_id: u }], ["stock_legacy_skip", { p_kind: "product", p_ids: [legA], p_skip: true, p_request_id: u }]] as const) {
  assert.ok([401, 403].includes((await rpc(name, null, args)).status), `${name} anonymous is refused`);
  for (const user of [plain, bare, viewer]) denied(await rpc(name, user, args)); // no grant, or stock.view alone
}
// A grant is per kind: product only, then supplier only.
await setGrants(viewer, ["stock.view", "stock.product.maintain"]);
assert.equal(ok(await legList(viewer, "product")).total_count, 5, "product-only user lists the five fixture products");
denied(await legList(viewer, "supplier"));
denied(await legImport(viewer, "supplier", [legS]));
denied(await legSkip(viewer, "supplier", [legS], true));
await setGrants(viewer, ["stock.view", "stock.supplier.maintain"]);
denied(await legList(viewer, "product"));
assert.equal(ok(await legList(viewer, "supplier")).total_count, 1);
await setGrants(viewer, ["stock.view"]);
invalid(await legList(executive, "job"), "invalid_kind");
invalid(await legList(executive, "product", { p_status: "bogus" }), "invalid_legacy_filter");

// Cost fields: absent without stock.cost_view, present with it. Contact details come with the maintain grant.
const rowA = (body: Record<string, unknown>) => list(body.rows).find(r => r.legacy_id === `${legKey}-A`)!;
assert.ok(!("last_price_centi" in rowA(ok(await legList(maint, "product")))), "no last price without stock.cost_view");
assert.equal(rowA(ok(await legList(full, "product"))).last_price_centi, "99000");
assert.equal(rowA(ok(await legList(executive, "product"))).last_price_centi, "99000");
const supplierRow = (body: Record<string, unknown>) => list(body.rows)[0]!;
assert.ok(!("total_cents" in supplierRow(ok(await legList(maint, "supplier")))), "no supplier total without stock.cost_view");
assert.equal(supplierRow(ok(await legList(maint, "supplier"))).phone, "0800000000");
assert.equal(supplierRow(ok(await legList(executive, "supplier"))).total_cents, "12345");
assert.deepEqual(list(ok(await legList(maint, "product")).rows).map(r => r.legacy_id), [`${legKey}-A`, `${legKey}-B`, `${legKey}-D1`, `${legKey}-D2`, `${legKey}-C`], "most bought first");

// Import: refusals first, then the writes. A and B share one unit label written two ways.
invalid(await legImport(maint, "product", []), "invalid_legacy_selection");
invalid(await legImport(maint, "product", [rid()]), "legacy_item_unavailable");
invalid(await legImport(maint, "product", [legS]), "legacy_item_unavailable");
invalid(await legImport(maint, "product", [legD1, legD2]), "duplicate_in_group");
const importRequest = rid();
const imported = ok(await legImport(maint, "product", [legA, legB], importRequest));
assert.equal(imported.imported, 2);
assert.deepEqual(ok(await legImport(maint, "product", [legB, legA], importRequest)), imported, "replay returns the same result");
conflict(await legImport(maint, "product", [legA], importRequest));
assert.equal(ok(await legImport(maint, "product", [legA])).imported, 0, "importing an imported row is a no-op");
assert.equal(ok(await legImport(maint, "product", [legD1])).imported, 1);
invalid(await legImport(maint, "product", [legD2]), "group_already_imported");
const afterImport = ok(await legList(maint, "product"));
assert.deepEqual(afterImport.counts, { undecided: 1, imported: 3, skipped: 0, left: 0 }, "D2 folds away behind D1");
assert.deepEqual(list(ok(await legList(maint, "product", { p_status: "undecided" })).rows).map(r => r.legacy_id), [`${legKey}-C`]);
const catalogNow = object(ok(await rpc("stock_catalog", executive)));
const newUnits = list(catalogNow.units).filter(unit => String(unit.label).toLowerCase() === `legacy unit ${run}`);
assert.equal(newUnits.length, 1, "one unit for both spellings");
const newProducts = list(catalogNow.products).filter(product => String(product.name).startsWith(`Legacy check ${run} `));
assert.equal(newProducts.length, 3);
assert.ok(newProducts.every(product => product.unit_id === newUnits[0]!.id && product.qty_decimals === 0 && product.is_active === true));

// Skip and undo. UPDATE ... WHERE over PostgREST; imported rows refuse; the folded D2 may be hidden.
assert.equal(ok(await legSkip(maint, "product", [legC], true)).changed, 1);
assert.equal(ok(await legSkip(maint, "product", [legC], true)).changed, 0);
assert.deepEqual(list(ok(await legList(maint, "product", { p_status: "skipped" })).rows).map(r => r.legacy_id), [`${legKey}-C`]);
assert.equal(ok(await legSkip(maint, "product", [legC], false)).changed, 1);
assert.deepEqual(ok(await legList(maint, "product")).counts, { undecided: 1, imported: 3, skipped: 0, left: 0 });
// p_left over PostgREST: none of these fixtures has an old-system balance, so the filter empties the list (B16b).
assert.equal(ok(await legList(maint, "product", { p_left: true })).total_count, 0);
invalid(await legSkip(maint, "product", [legA], true), "legacy_already_imported");
invalid(await legSkip(maint, "product", [legA], false), "legacy_already_imported");
invalid(await legSkip(maint, "product", [rid()], true), "legacy_item_unavailable");
invalid(await legSkip(maint, "product", [], true), "invalid_legacy_selection");
assert.equal(ok(await legSkip(maint, "product", [legC, legD2], true)).changed, 2);

// Supplier import carries the contact details into the catalog.
assert.equal(ok(await legImport(maint, "supplier", [legS])).imported, 1);
const catalogAfter = object(ok(await rpc("stock_catalog", executive)));
const importedSupplier = list(catalogAfter.suppliers).find(supplier => supplier.name === `Legacy check ${run} supplier`);
assert.ok(importedSupplier && importedSupplier.phone === "0800000000" && typeof importedSupplier.tax_id === "string", "supplier and its contact details are in the catalog");
assert.deepEqual(ok(await legList(maint, "supplier")).counts, { undecided: 0, imported: 1, skipped: 0, left: 0 });
invalid(await legSkip(maint, "supplier", [legS], true), "legacy_already_imported");
assert.ok(Number(sql(`select count(*) from private.sales_events where action = 'stock.legacy.import' and actor_id = '${maint.id}'`)) >= 3, "imports are audited");

console.log(`PASS: stock foundation over HTTP (run ${run}; Login Server Action ${appUp ? "checked" : "SKIPPED, app not on :3100"})`);
