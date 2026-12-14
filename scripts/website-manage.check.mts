import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { localEnvironment } from "./dev-local.mjs";

// ADR 0078 §6-§7 / ADR 0080 §5 / #125: website.manage and the public website-media bucket, over real PostgREST and Storage with each actor's JWT.
// Synthetic accounts and objects, local stack only. Every Staff reads all Leads by design (ADR 0080 §3), so Lead visibility is not asserted here.
assert.equal(process.argv.length, 2);
const status: Record<string, string> = JSON.parse(execFileSync("supabase", ["status", "--output", "json"], {
  encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
}));
const local = localEnvironment(status);
const database = new URL(status.DB_URL);
assert.equal(database.hostname, "127.0.0.1");
assert.equal(database.port, "54322");
const api = local.NEXT_PUBLIC_SUPABASE_URL;
const apikey = local.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const admin = createClient(api, status.SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
function sql(query: string) {
  return execFileSync("psql", ["-X", "-h", database.hostname, "-p", database.port, "-U", decodeURIComponent(database.username), "-d", database.pathname.slice(1),
    "-v", "ON_ERROR_STOP=1", "-At", "-c", query], { encoding: "utf8", env: { ...process.env, PGPASSWORD: decodeURIComponent(database.password) }, stdio: ["ignore", "pipe", "pipe"] }).trim();
}
const listed = await admin.auth.admin.listUsers({ perPage: 1000 });
assert.equal(listed.error, null);
async function actor(name: string, role: "sale" | "executive") {
  const email = `webmanage_${name}@staff.taraville.invalid`;
  const password = `LocalOnly-${randomUUID()}`;
  const existing = listed.data.users.find(user => user.email === email);
  const result = existing ? await admin.auth.admin.updateUserById(existing.id, { password, email_confirm: true })
    : await admin.auth.admin.createUser({ email, password, email_confirm: true });
  assert.equal(result.error, null);
  const id = result.data.user?.id;
  assert.ok(id && /^[\da-f-]{36}$/.test(id));
  sql(`update public.staff set role='${role}',full_name='Synthetic ${name}',is_active=true where id='${id}'`);
  sql(`delete from private.sales_capabilities where staff_id='${id}'`); // start from the role default
  const session = await admin.auth.signInWithPassword({ email, password });
  assert.equal(session.error, null);
  assert.ok(session.data.session);
  return { id, token: session.data.session.access_token };
}
const executive = await actor("executive", "executive");
const web = await actor("web", "sale"); // maintains the website; catalog.manage switched off below
const plain = await actor("plain", "sale"); // a default Staff
type Actor = typeof web;
const auth = (user?: Actor) => ({ apikey, Authorization: `Bearer ${user?.token ?? apikey}` });
async function rpc(name: string, user: Actor, payload: Record<string, unknown> = {}) {
  const response = await fetch(`${api}/rest/v1/rpc/${name}`, { method: "POST", headers: { ...auth(user), "Content-Type": "application/json" },
    body: JSON.stringify(payload), signal: AbortSignal.timeout(15000) });
  return { status: response.status, body: await response.json() as Record<string, unknown> };
}
type Result = Awaited<ReturnType<typeof rpc>>;
const ok = (result: Result) => { assert.equal(result.status, 200, JSON.stringify(result.body)); return result.body; };
const refused = (result: Result, status: number, message: string, label: string) => {
  assert.equal(result.status, status, `${label}: ${JSON.stringify(result.body)}`);
  assert.equal(result.body.message, message, label);
};
const setCapability = (by: Actor, user: Actor, action: string, enabled: boolean, scope = "all") =>
  rpc("sales_set_capability", by, { p_staff_id: user.id, p_action: action, p_enabled: enabled, p_scope: scope, p_request_id: randomUUID() });

// ---- Permission: Executive-held by default, grantable per person with scope 'all' only.
assert.equal(ok(await rpc("sales_bootstrap", plain)).can_website, false, "a default Staff does not hold website.manage");
refused(await setCapability(executive, web, "website.manage", true, "own"), 400, "website_scope_all_only", "scope own");
refused(await setCapability(plain, web, "website.manage", true), 403, "executive_required", "Staff cannot grant");
ok(await setCapability(executive, web, "website.manage", true));
ok(await setCapability(executive, web, "catalog.manage", false));
const boot = ok(await rpc("sales_bootstrap", web));
assert.equal(boot.can_website, true);
assert.equal(boot.can_catalog, false);
assert.ok(Array.isArray(boot.developments), "the catalog loads for a website.manage holder");

// ---- A website-only holder cannot change core catalog data.
const development = randomUUID(), unit = randomUUID();
sql(`insert into private.sales_developments(id,name,created_by) values('${development}','Synthetic website development','${executive.id}');
insert into private.sales_units(id,development_id,code,created_by) values('${unit}','${development}','W1','${executive.id}')`);
refused(await rpc("sales_save_development", web, { p_id: development, p_expected_version: 1, p_name: "Renamed", p_address: "", p_location: {}, p_land_price_per_wah_cents: null, p_is_active: true, p_request_id: randomUUID() }),
  403, "sales_permission_denied", "development save");
refused(await rpc("sales_save_unit", web, { p_id: unit, p_expected_version: 1, p_development_id: development, p_code: "W1", p_details: {},
  p_list_price_cents: "1", p_is_active: true, p_house_model_id: null, p_request_id: randomUUID() }), 403, "sales_permission_denied", "unit save");
assert.equal(sql(`select name from private.sales_developments where id='${development}'`), "Synthetic website development");

// ---- Bucket: public read by URL, writes only by holders, no listing, no replace or delete.
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jS1sAAAAASUVORK5CYII=", "base64");
const upload = (path: string, user?: Actor, type = "image/png", upsert = false, body: Uint8Array = png) =>
  fetch(`${api}/storage/v1/object/website-media/${path}`, { method: "POST",
    headers: { ...auth(user), "Content-Type": type, "x-upsert": String(upsert) }, body: new Uint8Array(body).buffer });
const accessDenied = async (response: Response, label: string) => {
  const body = await response.json() as { code?: string };
  assert.equal(body.code, "AccessDenied", `${label}: ${response.status} ${JSON.stringify(body)}`);
};
const object = `check/${randomUUID()}.png`;
assert.equal((await upload(object, web)).status, 200, "a holder uploads");
await accessDenied(await upload(`check/${randomUUID()}.png`, plain), "a non-holder cannot upload");
await accessDenied(await upload(`check/${randomUUID()}.png`), "anon cannot upload");
assert.notEqual((await upload(`check/${randomUUID()}.txt`, web, "text/plain", false, Buffer.from("not an image"))).status, 200, "only images");
const publicUrl = `${api}/storage/v1/object/public/website-media/${object}`;
const read = await fetch(publicUrl);
assert.equal(read.status, 200, "anyone reads the object by URL");
assert.equal((await read.arrayBuffer()).byteLength, png.length);
const listing = await fetch(`${api}/storage/v1/object/list/website-media`, { method: "POST", headers: { ...auth(), "Content-Type": "application/json" },
  body: JSON.stringify({ prefix: "check", limit: 100 }) });
const names = listing.ok ? (await listing.json() as { name: string }[]).map(item => item.name) : [];
assert.ok(!names.some(name => object.endsWith(name)), "anon cannot list objects");
await accessDenied(await upload(object, web, "image/png", true, Buffer.concat([png, png])), "a holder cannot replace");
await accessDenied(await fetch(`${api}/storage/v1/object/website-media/${object}`, { method: "DELETE", headers: auth(web) }), "a holder cannot delete");
const after = await fetch(publicUrl);
assert.equal(after.status, 200, "a holder cannot delete");
assert.equal((await after.arrayBuffer()).byteLength, png.length, "a holder cannot replace");

// Clean up this run's object (service role; the app itself has no delete path).
assert.equal((await admin.storage.from("website-media").remove([object])).error, null);
console.log("website-manage.check: ok");
