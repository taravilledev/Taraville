// Local Supabase stack only (supabase start). Run: node supabase/checks/website-media-http.check.mts
// ADR 0080 over the real API: default Staff reach catalog, Stock and website work; Executive-only calls are refused; job title; and
// website phase 3: who may upload to the public website-media bucket, and what anon can do with it.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";

assert.equal(process.argv.length, 2, "No alternate targets or credentials accepted");
const status = spawnSync("supabase", ["status", "-o", "env"], { encoding: "utf8", timeout: 20000 });
assert.equal(status.status, 0, "supabase status failed: is the local stack running?");
const env = Object.fromEntries(status.stdout.split("\n").map(line => line.match(/^(\w+)="?(.*?)"?$/)).filter(Boolean).map(m => [m![1], m![2]]));
const origin = env.API_URL;
assert.match(origin, /^http:\/\/(127\.0\.0\.1|localhost):\d+$/, "Local stack only");
const anonKey = env.ANON_KEY, serviceKey = env.SERVICE_ROLE_KEY;
assert.ok(anonKey && serviceKey, "Local keys missing");
const runId = randomUUID().replaceAll("-", "").slice(0, 12);
const password = randomBytes(32).toString("base64url");
// 1x1 transparent PNG
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

async function api(path: string, init: RequestInit & { token?: string } = {}) {
  const { token = anonKey, ...rest } = init;
  return fetch(origin + path, { ...rest, headers: { apikey: anonKey, Authorization: `Bearer ${token}`, ...(rest.headers ?? {}) }, signal: AbortSignal.timeout(10000) });
}
async function admin(path: string, method: string, body?: unknown) {
  const response = await api(path, { method, token: serviceKey, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  assert.ok(response.ok, `${method} ${path.split("?")[0]} returned HTTP ${response.status}`);
  return response.status === 204 ? null : await response.json();
}
function sql(statement: string) {
  const result = spawnSync("docker", ["exec", "-i", "supabase_db_Taraville_pj", "psql", "-U", "postgres", "-d", "postgres", "-X", "-qAt", "-v", "ON_ERROR_STOP=1"], { input: statement, encoding: "utf8", timeout: 10000 });
  assert.equal(result.status, 0, "Local SQL failed");
}
async function createUser(role: string, label = role) {
  const email = `web-${label}-${runId}@staff.taraville.invalid`;
  const user = await admin("/auth/v1/admin/users", "POST", { email, password, email_confirm: true, user_metadata: { full_name: `Web ${role}`, role, is_active: true } });
  // The provisioning trigger always creates a Sale; the role is set the way an owner would, in the database.
  assert.match(user.id, /^[0-9a-f-]{36}$/);
  sql(`update public.staff set role = '${role}', is_active = true where id = '${user.id}'`);
  const login = await (await api("/auth/v1/token?grant_type=password", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) })).json();
  assert.equal(typeof login.access_token, "string", "login must return a token");
  return { id: user.id as string, token: login.access_token as string };
}
const upload = (path: string, token: string, type = "image/png", body: BodyInit = new Uint8Array(png), headers: Record<string, string> = {}) =>
  api(`/storage/v1/object/website-media/${path}`, { method: "POST", token, headers: { "Content-Type": type, ...headers }, body });

const users: string[] = [];
const objects: string[] = [];
try {
  const executive = await createUser("executive"); users.push(executive.id);
  const plain = await createUser("sale", "plain"); users.push(plain.id);       // Staff on defaults only: no grant rows at all
  const holder = await createUser("sale", "holder"); users.push(holder.id);   // Staff the Executive grants website.manage to
  const rpc = (name: string, token: string, body: unknown) => api(`/rest/v1/rpc/${name}`, { method: "POST", token, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

  // ADR 0080: a default Staff user reaches work that used to need a grant, and still cannot do Executive-only work.
  const boot = await (await rpc("sales_bootstrap", plain.token, {})).json();
  assert.equal(boot.can_catalog, true, "default Staff holds catalog.manage");
  assert.equal(boot.can_website, false, "website.manage is not in the Staff default (public bucket, no delete): an Executive grants it per person");
  const stockAccess = await (await rpc("stock_access", plain.token, {})).json();
  assert.equal(stockAccess.view, true, "default Staff holds stock.view");
  const selfGrant = await rpc("sales_set_capability", plain.token, { p_staff_id: plain.id, p_action: "website.manage", p_scope: "all", p_enabled: true, p_request_id: randomUUID() });
  assert.equal(selfGrant.status, 403, "Staff cannot grant capabilities (executive only)");
  assert.equal((await selfGrant.json()).message, "executive_required");
  const noTitle = await rpc("staff_set_job_title", plain.token, { p_staff_id: plain.id, p_job_title: "sales", p_request_id: randomUUID() });
  assert.equal(noTitle.status, 403, "Staff cannot set a job title");
  const titled = await rpc("staff_set_job_title", executive.token, { p_staff_id: plain.id, p_job_title: "marketing", p_request_id: randomUUID() });
  assert.equal(titled.status, 200, `Executive sets a job title: ${await titled.clone().text()}`);
  assert.equal((await (await rpc("sales_bootstrap", executive.token, {})).json()).staff.find((row: { id: string }) => row.id === plain.id).job_title, "marketing");

  const granted = await rpc("sales_set_capability", executive.token, { p_staff_id: holder.id, p_action: "website.manage", p_scope: "all", p_enabled: true, p_request_id: randomUUID() });
  assert.equal(granted.status, 200, `grant failed: ${await granted.text()}`);
  assert.equal((await (await rpc("sales_bootstrap", holder.token, {})).json()).can_website, true, "a granted Staff holds website.manage");

  const path = `check-${runId}/holder.png`;
  assert.equal((await upload(path, holder.token)).status, 200, "a Staff granted website.manage uploads a png");
  objects.push(path);

  const denied = await upload(`check-${runId}/plain.png`, plain.token);
  assert.ok(denied.status === 400 || denied.status === 403, `an upload without website.manage (Staff default) must be refused, got ${denied.status}`);
  const anonUpload = await upload(`check-${runId}/anon.png`, anonKey);
  assert.ok(anonUpload.status === 400 || anonUpload.status === 401 || anonUpload.status === 403, `an anon upload must be refused, got ${anonUpload.status}`);
  const wrongType = await upload(`check-${runId}/note.txt`, holder.token, "text/plain", "hello");
  assert.ok(wrongType.status >= 400, "a text file must be refused by the bucket mime list");
  const big = await upload(`check-${runId}/big.png`, holder.token, "image/png", new Uint8Array(5 * 1024 * 1024 + 1));
  assert.ok(big.status >= 400, "an image over 5 MB must be refused");

  // Public read by URL works with no credentials; listing does not.
  const read = await fetch(`${origin}/storage/v1/object/public/website-media/${path}`, { signal: AbortSignal.timeout(10000) });
  assert.equal(read.status, 200, "anon GET of a public object");
  assert.equal(read.headers.get("content-type"), "image/png");
  const list = await api("/storage/v1/object/list/website-media", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prefix: `check-${runId}`, limit: 10 }) });
  const listed = list.ok ? await list.json() : [];
  assert.deepEqual(listed, [], "anon must not list the bucket");

  // Nobody replaces or deletes an object through the API, a holder included.
  const replace = await upload(path, holder.token, "image/png", new Uint8Array(Buffer.concat([png, Buffer.from("x")])), { "x-upsert": "true" });
  assert.ok(replace.status >= 400, "a holder must not replace an object");
  const remove = await api(`/storage/v1/object/website-media/${path}`, { method: "DELETE", token: holder.token });
  assert.ok(!remove.ok || (await remove.json().catch(() => [])).length === 0, "a holder must not delete an object");
  const after = await fetch(`${origin}/storage/v1/object/public/website-media/${path}`, { signal: AbortSignal.timeout(10000) });
  assert.equal(after.status, 200, "the object must survive");
  assert.equal(Buffer.from(await after.arrayBuffer()).length, png.length, "the object must be unchanged");
  console.log("PASS: website-media upload, public read, list/replace/delete refusals");
} finally {
  // Synthetic fixtures only: service role removes what this run created.
  for (const path of objects) await api(`/storage/v1/object/website-media/${path}`, { method: "DELETE", token: serviceKey });
  if (users.length) {
    const ids = users.map(id => `'${id}'`).join(",");
    sql(`delete from private.sales_capabilities where staff_id in (${ids}) or changed_by in (${ids});
      delete from private.sales_events where actor_id in (${ids}); delete from private.sales_requests where actor_id in (${ids}); delete from public.staff where id in (${ids})`);
  }
  for (const id of users) await api(`/auth/v1/admin/users/${id}`, { method: "DELETE", token: serviceKey });
}
