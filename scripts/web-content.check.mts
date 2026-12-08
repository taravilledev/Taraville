import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { localEnvironment } from "./dev-local.mjs";

// ADR 0078 / plan-website-content phase 4 (#126): sales_save_web_content and sales_web_contents over real PostgREST and Storage with each actor's JWT.
// Synthetic accounts, rows and objects, local stack only; the rows and objects this run creates are removed at the end.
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
  const email = `webcontent_${name}@staff.taraville.invalid`;
  const password = `LocalOnly-${randomUUID()}`;
  const existing = listed.data.users.find(user => user.email === email);
  const result = existing ? await admin.auth.admin.updateUserById(existing.id, { password, email_confirm: true })
    : await admin.auth.admin.createUser({ email, password, email_confirm: true });
  assert.equal(result.error, null);
  const id = result.data.user?.id;
  assert.ok(id && /^[\da-f-]{36}$/.test(id));
  sql(`update public.staff set role='${role}',full_name='Synthetic webcontent ${name}',is_active=true where id='${id}'`);
  sql(`delete from private.sales_capabilities where staff_id='${id}'`); // start from the role default
  const session = await admin.auth.signInWithPassword({ email, password });
  assert.equal(session.error, null);
  assert.ok(session.data.session);
  return { id, token: session.data.session.access_token };
}
const executive = await actor("executive", "executive");
const web = await actor("web", "sale"); // website.manage only
const catalog = await actor("catalog", "sale"); // catalog.manage only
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
ok(await rpc("sales_set_capability", executive, { p_staff_id: web.id, p_action: "website.manage", p_enabled: true, p_scope: "all", p_request_id: randomUUID() }));
ok(await rpc("sales_set_capability", executive, { p_staff_id: web.id, p_action: "catalog.manage", p_enabled: false, p_scope: "all", p_request_id: randomUUID() }));
ok(await rpc("sales_set_capability", executive, { p_staff_id: catalog.id, p_action: "catalog.manage", p_enabled: true, p_scope: "all", p_request_id: randomUUID() }));

// Synthetic catalog records, made by the Executive through the real RPCs.
const run = randomUUID().slice(0, 8);
const model = ok(await rpc("sales_save_house_model", executive, { p_id: null, p_expected_version: null, p_brand: "BAAN_KUNAPAP", p_code: `WC${run}`,
  p_name: "Synthetic web model", p_series: "", p_storeys: 2, p_bedrooms: 3, p_bathrooms: 2, p_parking: 2, p_usable_area_m2: 150, p_min_land_wah2: 50,
  p_frontage_m: 10, p_depth_m: 15, p_is_active: true, p_request_id: randomUUID() })) as { id: string; version: number };
const developments = [randomUUID(), randomUUID()];
for (const id of developments) sql(`insert into private.sales_developments(id,name,created_by) values('${id}','Synthetic web development ${run}','${executive.id}')`);

const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jS1sAAAAASUVORK5CYII=", "base64");
const uploaded: string[] = [];
async function upload(folder: string, target: string) {
  const path = `${folder}/${target}/${randomUUID()}.png`;
  const response = await fetch(`${api}/storage/v1/object/website-media/${path}`, { method: "POST",
    headers: { ...auth(web), "Content-Type": "image/png", "x-upsert": "false" }, body: new Uint8Array(png).buffer });
  assert.equal(response.status, 200, `upload ${path}`);
  uploaded.push(path);
  return path;
}
const save = (user: Actor, payload: Record<string, unknown>) => rpc("sales_save_web_content", user, {
  p_kind: "house_model", p_target_id: model.id, p_expected_version: null, p_status: "draft", p_slug: null, p_tagline: "", p_description: "",
  p_highlights: [], p_starting_price_cents: null, p_map_url: null, p_facilities: [], p_images: [], p_request_id: randomUUID(), ...payload,
});
type Contents = { house_models: { target_id: string; status: string; images: { alt: string; caption: string; floor: number | null }[]; version: number }[];
  developments: { target_id: string; slug: string; version: number }[] };
const contents = async (user: Actor) => ok(await rpc("sales_web_contents", user)) as unknown as Contents;

try {
  // ---- Permission split (ADR 0078 §6): catalog.manage alone cannot touch web content; website.manage alone cannot touch core fields.
  refused(await save(catalog, {}), 403, "sales_permission_denied", "catalog-only save");
  refused(await rpc("sales_web_contents", catalog), 403, "sales_permission_denied", "catalog-only read");
  refused(await rpc("sales_save_house_model", web, { p_id: model.id, p_expected_version: model.version, p_brand: "BAAN_KUNAPAP", p_code: `WC${run}`,
    p_name: "Renamed", p_series: "", p_storeys: null, p_bedrooms: null, p_bathrooms: null, p_parking: null, p_usable_area_m2: null, p_min_land_wah2: null,
    p_frontage_m: null, p_depth_m: null, p_is_active: true, p_request_id: randomUUID() }), 403, "sales_permission_denied", "web-only core save");

  // ---- Images must be this item's uploaded objects; a blank alt is filled with "<name> <caption>".
  const hero = await upload("house-models", model.id);
  const plan = await upload("house-models", model.id);
  const otherItem = await upload("house-models", developments[0]);
  refused(await save(web, { p_images: [{ path: `house-models/${model.id}/${randomUUID()}.png`, kind: "hero", caption: "", alt: "" }] }),
    400, "invalid_web_image", "image never uploaded");
  refused(await save(web, { p_images: [{ path: otherItem, kind: "hero", caption: "", alt: "" }] }), 400, "invalid_web_image", "image of another item");
  refused(await save(web, { p_images: [{ path: hero, kind: "site_plan", caption: "", alt: "" }] }), 400, "invalid_web_image", "site plan on a House Model");
  refused(await save(web, { p_starting_price_cents: "0" }), 400, "invalid_web_content", "zero price");

  const requestId = randomUUID();
  const draft = { p_request_id: requestId, p_tagline: "บ้านสองชั้น", p_highlights: ["ห้องนอนใหญ่"], p_starting_price_cents: "259000000",
    p_images: [{ path: hero, kind: "hero", caption: "หน้าบ้าน", alt: "" }, { path: plan, kind: "plan", caption: "ชั้นล่าง", alt: "แปลนชั้น 1", floor: 1 }] };
  assert.deepEqual(ok(await save(web, draft)), { id: model.id, version: 1 });
  assert.deepEqual(ok(await save(web, draft)), { id: model.id, version: 1 }, "a replay returns the first result");
  const first = (await contents(web)).house_models.find(item => item.target_id === model.id);
  assert.equal(first?.status, "draft");
  assert.equal(first?.images[0].alt, "Synthetic web model หน้าบ้าน", "blank alt gets the default");
  assert.equal(first?.images[1].alt, "แปลนชั้น 1");
  assert.equal(first?.images[1].floor, 1);
  assert.equal(sql(`select published_at is null from private.sales_house_models where id='${model.id}'`), "t", "a draft does not lock the code");
  refused(await save(web, {}), 409, "stale_web_content", "a second first-save is stale");

  // ---- Publishing locks the House Model code (phase 1); hiding keeps the lock.
  assert.deepEqual(ok(await save(web, { ...draft, p_request_id: randomUUID(), p_expected_version: 1, p_status: "published" })), { id: model.id, version: 2 });
  assert.equal(sql(`select published_at is not null from private.sales_house_models where id='${model.id}'`), "t");
  refused(await rpc("sales_save_house_model", executive, { p_id: model.id, p_expected_version: model.version, p_brand: "BAAN_KUNAPAP", p_code: `WD${run}`,
    p_name: "Synthetic web model", p_series: "", p_storeys: 2, p_bedrooms: 3, p_bathrooms: 2, p_parking: 2, p_usable_area_m2: 150, p_min_land_wah2: 50,
    p_frontage_m: 10, p_depth_m: 15, p_is_active: true, p_request_id: randomUUID() }), 400, "house_model_code_locked", "code locked after publishing");
  ok(await save(web, { ...draft, p_request_id: randomUUID(), p_expected_version: 2, p_status: "hidden" }));
  assert.equal((await contents(executive)).house_models.find(item => item.target_id === model.id)?.status, "hidden", "Executive holds website.manage by default");

  // ---- Developments: slug rules and uniqueness, https map link, site plan image.
  const site = await upload("developments", developments[0]);
  const development = (target: string, payload: Record<string, unknown>) => save(web, { p_kind: "development", p_target_id: target, p_slug: `wc-${run}`, ...payload });
  refused(await development(developments[0], { p_slug: "Two Words" }), 400, "invalid_web_slug", "bad slug");
  refused(await development(developments[0], { p_map_url: "http://maps.example" }), 400, "invalid_web_content", "map must be https");
  assert.deepEqual(ok(await development(developments[0], { p_status: "published", p_map_url: "https://maps.example/x", p_facilities: ["สระว่ายน้ำ"],
    p_images: [{ path: site, kind: "site_plan", caption: "", alt: "" }] })), { id: developments[0], version: 1 });
  refused(await development(developments[1], { p_slug: `WC-${run}` }), 400, "duplicate_web_slug", "slug unique across Developments (case-folded)");
  const stored = (await contents(web)).developments.find(item => item.target_id === developments[0]);
  assert.equal(stored?.slug, `wc-${run}`);
  assert.equal(sql(`select count(*) from private.sales_events where action='web_content.save' and detail->>'id' in ('${model.id}','${developments[0]}')`), "4");
} finally {
  // Remove only what this run created (local stack; the app itself has no delete path).
  sql(`delete from private.sales_web_house_models where house_model_id='${model.id}';
    delete from private.sales_web_developments where development_id in ('${developments.join("','")}');
    delete from private.sales_house_models where id='${model.id}';
    delete from private.sales_developments where id in ('${developments.join("','")}')`);
  if (uploaded.length) assert.equal((await admin.storage.from("website-media").remove(uploaded)).error, null);
}
console.log("web-content.check: ok");
