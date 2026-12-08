import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { localEnvironment } from "./dev-local.mjs";

// ADR 0078 §4 / plan-website-content phase 5a (#127): web_house_models / web_house_model read with the anon key only.
// Fixtures are made by a synthetic Executive through the real RPCs; local stack only; this run's rows and objects are removed at the end.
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
const email = "webpublic_executive@staff.taraville.invalid";
const password = `LocalOnly-${randomUUID()}`;
const existing = (await admin.auth.admin.listUsers({ perPage: 1000 })).data.users.find(user => user.email === email);
const created = existing ? await admin.auth.admin.updateUserById(existing.id, { password, email_confirm: true })
  : await admin.auth.admin.createUser({ email, password, email_confirm: true });
assert.equal(created.error, null);
const executiveId = created.data.user!.id;
sql(`update public.staff set role='executive',full_name='Synthetic webpublic executive',is_active=true where id='${executiveId}'`);
sql(`delete from private.sales_capabilities where staff_id='${executiveId}'`);
const signedIn = await admin.auth.signInWithPassword({ email, password });
assert.equal(signedIn.error, null);
const token = signedIn.data.session!.access_token;

async function rpc(name: string, payload: Record<string, unknown>, bearer = apikey) {
  const response = await fetch(`${api}/rest/v1/rpc/${name}`, { method: "POST", headers: { apikey, Authorization: `Bearer ${bearer}`, "Content-Type": "application/json" },
    body: JSON.stringify(payload), signal: AbortSignal.timeout(15000) });
  return { status: response.status, body: await response.json() as unknown };
}
const asExecutive = async (name: string, payload: Record<string, unknown>) => {
  const result = await rpc(name, payload, token);
  assert.equal(result.status, 200, `${name}: ${JSON.stringify(result.body)}`);
  return result.body as { id: string; version: number };
};

const run = randomUUID().slice(0, 6).toUpperCase();
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jS1sAAAAASUVORK5CYII=", "base64");
const uploaded: string[] = [], models: string[] = [];
async function model(code: string, brand: string, active: boolean, web: "draft" | "published" | "hidden" | null) {
  const saved = await asExecutive("sales_save_house_model", { p_id: null, p_expected_version: null, p_brand: brand, p_code: code, p_name: `Synthetic ${code}`,
    p_series: "S", p_storeys: 2, p_bedrooms: 3, p_bathrooms: 2, p_parking: 2, p_usable_area_m2: 150.5, p_min_land_wah2: 50, p_frontage_m: 10, p_depth_m: null,
    p_is_active: active, p_request_id: randomUUID() });
  models.push(saved.id);
  if (!web) return saved.id;
  const images = [];
  for (const kind of ["hero", "plan"]) {
    const path = `house-models/${saved.id}/${randomUUID()}.png`;
    const response = await fetch(`${api}/storage/v1/object/website-media/${path}`, { method: "POST",
      headers: { apikey, Authorization: `Bearer ${token}`, "Content-Type": "image/png", "x-upsert": "false" }, body: new Uint8Array(png).buffer });
    assert.equal(response.status, 200);
    uploaded.push(path);
    images.push({ path, kind, caption: kind === "hero" ? "หน้าบ้าน" : "", alt: "", floor: kind === "plan" ? 1 : null });
  }
  await asExecutive("sales_save_web_content", { p_kind: "house_model", p_target_id: saved.id, p_expected_version: null, p_status: web, p_slug: null,
    p_tagline: "คำโปรย", p_description: "คำบรรยาย", p_highlights: ["จุดเด่น"], p_starting_price_cents: "259000050", p_map_url: null, p_facilities: [],
    p_images: images, p_request_id: randomUUID() });
  return saved.id;
}

type Item = Record<string, unknown> & { slug: string; images?: { path: string }[]; hero?: { path: string } };
const uuid = /[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}/i;
// No id field anywhere, and no uuid outside image object paths (those are bucket names: ADR 0078 §7).
function assertNoInternalId(value: unknown, label: string) {
  const text = JSON.stringify(value, (key, item) => key === "path" ? undefined : item);
  assert.ok(!/"[a-z_]*id"\s*:/i.test(text), `${label}: id field in ${text}`);
  assert.ok(!uuid.test(text), `${label}: uuid in ${text}`);
}

try {
  const visible = await model(`PUB${run}`, "BAAN_KUNAPAP", true, "published");
  await model(`DRF${run}`, "BAAN_KUNAPAP", true, "draft");
  await model(`HID${run}`, "BAAN_KUNAPAP", true, "hidden");
  await model(`OFF${run}`, "BAAN_KUNAPAP", false, "published");
  await model(`NON${run}`, "BAAN_KUNAPAP", true, null);
  await model(`TV${run}`, "TARAVILLE", true, "published");
  const mine = (items: Item[]) => items.filter(item => item.slug.endsWith(run.toLowerCase())).map(item => item.slug).sort();

  // ---- List: only the published, active model of the asked brand.
  const list = await rpc("web_house_models", { p_brand: "BAAN_KUNAPAP" });
  assert.equal(list.status, 200, JSON.stringify(list.body));
  const items = list.body as Item[];
  assert.deepEqual(mine(items), [`pub${run.toLowerCase()}`]);
  assertNoInternalId(items, "list");
  const card = items.find(item => item.slug === `pub${run.toLowerCase()}`)!;
  assert.deepEqual(Object.keys(card).sort(), ["bathrooms", "bedrooms", "brand", "code", "hero", "min_land_wah2", "name", "parking", "series", "slug",
    "starting_price", "storeys", "tagline", "usable_area_m2"]);
  assert.equal(card.starting_price, 2590000.5);
  assert.equal(card.hero?.path.startsWith(`house-models/${visible}/`), true);
  assert.deepEqual(mine((await rpc("web_house_models", { p_brand: "TARAVILLE" })).body as Item[]), [`tv${run.toLowerCase()}`]);
  assert.deepEqual((await rpc("web_house_models", { p_brand: "NOPE" })).body, []);

  // ---- Detail: found by brand + slug (any case); everything not visible is null.
  const detail = await rpc("web_house_model", { p_brand: "BAAN_KUNAPAP", p_slug: ` PUB${run} ` });
  assert.equal(detail.status, 200);
  const page = detail.body as Item;
  assert.deepEqual(Object.keys(page).sort(), ["bathrooms", "bedrooms", "brand", "code", "description", "frontage_m", "hero", "highlights", "images",
    "min_land_wah2", "name", "parking", "series", "slug", "starting_price", "storeys", "tagline", "usable_area_m2"], "depth_m is null so it is left out");
  assert.deepEqual(page.images, [
    { path: page.images![0].path, kind: "hero", alt: `Synthetic PUB${run} หน้าบ้าน`, caption: "หน้าบ้าน" },
    { path: page.images![1].path, kind: "plan", alt: `Synthetic PUB${run}`, floor: 1 },
  ]);
  assertNoInternalId(page, "detail");
  for (const code of [`DRF${run}`, `HID${run}`, `OFF${run}`, `NON${run}`, `nothing${run}`]) {
    assert.equal((await rpc("web_house_model", { p_brand: "BAAN_KUNAPAP", p_slug: code })).body, null, `${code} is not visible`);
  }
  assert.equal((await rpc("web_house_model", { p_brand: "TARAVILLE", p_slug: `PUB${run}` })).body, null, "slug is per brand");

  // ---- Anon reaches nothing else: the drafts RPC and the private helper are refused.
  assert.notEqual((await rpc("sales_web_contents", {})).status, 200);
  assert.notEqual((await rpc("web_house_model_json", { p_id: visible, p_full: true })).status, 200);
} finally {
  const ids = models.map(id => `'${id}'`).join(",") || "null";
  sql(`delete from private.sales_web_house_models where house_model_id in (${ids}); delete from private.sales_house_models where id in (${ids})`);
  if (uploaded.length) assert.equal((await admin.storage.from("website-media").remove(uploaded)).error, null);
}
console.log("web-house-models.check: ok");
