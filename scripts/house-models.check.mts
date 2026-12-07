import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { localEnvironment } from "./dev-local.mjs";

// ADR 0079 / #123: sales_save_house_model over real PostgREST with each actor's JWT. Synthetic rows, local stack only.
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
  const email = `housemodel_${name}@staff.taraville.invalid`;
  const password = `LocalOnly-${randomUUID()}`;
  const existing = listed.data.users.find(user => user.email === email);
  const result = existing ? await admin.auth.admin.updateUserById(existing.id, { password, email_confirm: true })
    : await admin.auth.admin.createUser({ email, password, email_confirm: true });
  assert.equal(result.error, null);
  const id = result.data.user?.id;
  assert.ok(id && /^[\da-f-]{36}$/.test(id));
  sql(`update public.staff set role='${role}',full_name='Synthetic ${name}',is_active=true where id='${id}'`);
  sql(`delete from private.sales_capabilities where staff_id='${id}'`);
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
const ok = (result: Result) => { assert.equal(result.status, 200, JSON.stringify(result.body)); return result.body as { id: string; version: number }; };
const refused = (result: Result, status: number, message: string, label: string) => {
  assert.equal(result.status, status, `${label}: ${JSON.stringify(result.body)}`);
  assert.equal(result.body.message, message, label);
};

const suffix = randomUUID().slice(0, 6).toUpperCase();
const code = `T${suffix}`;
const fields = (overrides: Record<string, unknown> = {}) => ({
  p_id: null, p_expected_version: null, p_brand: "TARAVILLE", p_code: code, p_name: "Synthetic model", p_series: " T ",
  p_storeys: 2, p_bedrooms: 3, p_bathrooms: 2, p_parking: 2, p_usable_area_m2: 180.5, p_min_land_wah2: 60,
  p_frontage_m: 12, p_depth_m: 20, p_is_active: true, p_request_id: randomUUID(), ...overrides,
});

// Create, then replay the same request: one row, same answer.
const createRequest = fields();
const created = ok(await rpc("sales_save_house_model", executive, createRequest));
assert.equal(created.version, 1);
assert.deepEqual(ok(await rpc("sales_save_house_model", executive, createRequest)), created, "replay returns the first result");
assert.equal(sql(`select count(*) from private.sales_house_models where brand='TARAVILLE' and code='${code}'`), "1", "replay creates no second row");
assert.equal(sql(`select series from private.sales_house_models where id='${created.id}'`), "T", "series is trimmed");

// Bootstrap returns the model to a catalog reader.
const boot = await rpc("sales_bootstrap", executive);
assert.equal(boot.status, 200);
const listedModel = (boot.body.house_models as { id: string; usable_area_m2: string; is_published: boolean }[]).find(item => item.id === created.id);
assert.ok(listedModel, "bootstrap lists the model");
assert.equal(listedModel.usable_area_m2, "180.50");
assert.equal(listedModel.is_published, false);

// Same code in another case in the same brand is refused; the other brand may reuse it.
refused(await rpc("sales_save_house_model", executive, fields({ p_code: code.toLowerCase() })), 400, "duplicate_house_model_code", "case-insensitive duplicate");
ok(await rpc("sales_save_house_model", executive, fields({ p_brand: "BAAN_KUNAPAP" })));
refused(await rpc("sales_save_house_model", executive, fields({ p_code: "C 101" })), 400, "invalid_house_model_code", "space in code");

// Edit with the current version works; a stale version is refused.
const edited = ok(await rpc("sales_save_house_model", executive, fields({ p_id: created.id, p_expected_version: 1, p_code: `${code}X`, p_name: "Renamed" })));
assert.equal(edited.version, 2);
refused(await rpc("sales_save_house_model", executive, fields({ p_id: created.id, p_expected_version: 1 })), 409, "stale_house_model", "stale version");

// A Staff without catalog.manage is refused; with the default (catalog.manage on) the save works.
const staffSave = ok(await rpc("sales_save_house_model", staff, fields({ p_code: `S${suffix}` })));
ok(await rpc("sales_set_capability", executive, { p_staff_id: staff.id, p_action: "catalog.manage", p_enabled: false, p_scope: "all", p_request_id: randomUUID() }));
refused(await rpc("sales_save_house_model", staff, fields({ p_id: staffSave.id, p_expected_version: 1, p_code: `S${suffix}`, p_is_active: false })),
  403, "sales_permission_denied", "non-holder");

// After first publication (phase 4 sets the marker) brand and code are locked; other fields still save.
sql(`update private.sales_house_models set published_at = now() where id='${created.id}'`);
refused(await rpc("sales_save_house_model", executive, fields({ p_id: created.id, p_expected_version: 2, p_code: `${code}Y` })), 400, "house_model_code_locked", "code locked");
refused(await rpc("sales_save_house_model", executive, fields({ p_id: created.id, p_expected_version: 2, p_code: `${code}X`, p_brand: "BAAN_KUNAPAP" })),
  400, "house_model_code_locked", "brand locked");
const inactive = ok(await rpc("sales_save_house_model", executive, fields({ p_id: created.id, p_expected_version: 2, p_code: `${code}X`, p_is_active: false })));
assert.equal(inactive.version, 3);

// No read path outside the RPCs.
const direct = await fetch(`${local.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/sales_house_models`, { headers: { apikey: local.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${executive.token}` } });
assert.notEqual(direct.status, 200, "private table is not exposed");

console.log("house-models.check: ok");
