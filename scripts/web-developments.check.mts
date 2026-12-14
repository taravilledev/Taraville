import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { localEnvironment } from "./dev-local.mjs";

// ADR 0078 §4 / plan-website-content phase 5b (#128): web_developments / web_development read with the anon key only.
// Catalog and web content are made by a synthetic Executive through the real RPCs; cases are opened through sales_create_case, then their
// status and Reservations are set in SQL (walking the contract flow is not what this checks). Local stack only.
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
const email = "webdev_executive@staff.taraville.invalid";
const password = `LocalOnly-${randomUUID()}`;
const existing = (await admin.auth.admin.listUsers({ perPage: 1000 })).data.users.find(user => user.email === email);
const created = existing ? await admin.auth.admin.updateUserById(existing.id, { password, email_confirm: true })
  : await admin.auth.admin.createUser({ email, password, email_confirm: true });
assert.equal(created.error, null);
const executiveId = created.data.user!.id;
sql(`update public.staff set role='executive',full_name='Synthetic webdev executive',is_active=true where id='${executiveId}'`);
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
  const result = await rpc(name, { ...payload, p_request_id: randomUUID() }, token);
  assert.equal(result.status, 200, `${name}: ${JSON.stringify(result.body)}`);
  return result.body as { id: string; version: number };
};

const run = randomUUID().slice(0, 6).toLowerCase();
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jS1sAAAAASUVORK5CYII=", "base64");
const uploaded: string[] = [], developments: string[] = [], models: string[] = [], leads: string[] = [];

async function image(folder: string, id: string, kind: string) {
  const path = `${folder}/${id}/${randomUUID()}.png`;
  const response = await fetch(`${api}/storage/v1/object/website-media/${path}`, { method: "POST",
    headers: { apikey, Authorization: `Bearer ${token}`, "Content-Type": "image/png", "x-upsert": "false" }, body: new Uint8Array(png).buffer });
  assert.equal(response.status, 200);
  uploaded.push(path);
  return { path, kind, caption: kind === "hero" ? "ทางเข้าโครงการ" : "", alt: "" };
}
async function webContent(kind: "house_model" | "development", id: string, web: string, slug: string | null, images: unknown[]) {
  await asExecutive("sales_save_web_content", { p_kind: kind, p_target_id: id, p_expected_version: null, p_status: web, p_slug: slug,
    p_tagline: "คำโปรย", p_description: "คำบรรยาย", p_highlights: ["จุดเด่น"], p_starting_price_cents: null,
    p_map_url: kind === "development" ? "https://maps.example.invalid/x" : null, p_facilities: kind === "development" ? ["สวน"] : [], p_images: images });
}
async function model(code: string, web: string | null) {
  const saved = await asExecutive("sales_save_house_model", { p_id: null, p_expected_version: null, p_brand: "TARAVILLE", p_code: code, p_name: `Synthetic ${code}`,
    p_series: "", p_storeys: null, p_bedrooms: null, p_bathrooms: null, p_parking: null, p_usable_area_m2: null, p_min_land_wah2: null, p_frontage_m: null,
    p_depth_m: null, p_is_active: true });
  models.push(saved.id);
  if (web) await webContent("house_model", saved.id, web, null, [await image("house-models", saved.id, "hero")]);
  return saved.id;
}
async function development(name: string, active: boolean, web: string | null) {
  const saved = await asExecutive("sales_save_development", { p_id: null, p_expected_version: null, p_name: `Synthetic ${name} ${run}`,
    p_address: "ถนนตัวอย่าง", p_location: {}, p_land_price_per_wah_cents: null, p_is_active: active });
  developments.push(saved.id);
  if (web) await webContent("development", saved.id, web, `${name}-${run}`, [await image("developments", saved.id, "hero"), await image("developments", saved.id, "site_plan")]);
  return saved.id;
}
async function plot(developmentId: string, code: string, baht: number, houseModelId: string | null = null, active = true) {
  return (await asExecutive("sales_save_unit", { p_id: null, p_expected_version: null, p_development_id: developmentId, p_code: code, p_details: {},
    p_list_price_cents: String(Math.round(baht * 100)), p_is_active: active, p_house_model_id: houseModelId })).id;
}
// Opens a real case on the Plot, then sets its status and Reservation the way the contract flow would leave them.
async function sale(unitId: string, caseStatus: string, reservation: "none" | "open" | "released") {
  const lead = randomUUID();
  leads.push(lead);
  sql(`insert into public.leads(id,brand,first_name,last_name,phone,owner_id,created_by,create_request_id,create_payload_hash,privacy_mode)
values('${lead}','TARAVILLE','Synthetic webdev','HTTP','0000000000','${executiveId}','${executiveId}','${randomUUID()}',repeat('0',64),'synthetic')`);
  const opened = await asExecutive("sales_create_case", { p_lead_id: lead, p_project_id: null, p_unit_id: unitId, p_customer_id: null });
  sql(`delete from private.sales_reservations where case_id='${opened.id}'`);
  if (reservation !== "none") {
    sql(`insert into private.sales_reservations(case_id,unit_id,confirmed_by${reservation === "released" ? ",released_by,released_at,release_reason" : ""})
values('${opened.id}','${unitId}','${executiveId}'${reservation === "released" ? `,'${executiveId}',now(),'synthetic'` : ""})`);
  }
  sql(`update private.sales_cases set status='${caseStatus}' where id='${opened.id}'`);
}

type Item = Record<string, unknown> & { slug: string; plots?: Record<string, unknown>[] };
const uuid = /[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}/i;
// No id field anywhere, and no uuid outside image object paths (those are bucket names: ADR 0078 §7).
function assertNoInternalId(value: unknown, label: string) {
  const text = JSON.stringify(value, (key, item) => key === "path" ? undefined : item);
  assert.ok(!/"[a-z_]*id"\s*:/i.test(text), `${label}: id field in ${text}`);
  assert.ok(!uuid.test(text), `${label}: uuid in ${text}`);
}

try {
  const published = await model(`TVP${run}`, "published");
  const drafted = await model(`TVD${run}`, "draft");
  const visible = await development("visible", true, "published");
  await development("draft", true, "draft");
  await development("hidden", true, "hidden");
  await development("off", false, "published");
  await development("none", true, null);

  await plot(visible, "A01", 3_000_000, published);       // no case → available, links to a visible model
  await sale(await plot(visible, "A02", 2_500_000.5, drafted), "draft", "none");      // draft, no Reservation → available; model not visible → no slug
  await sale(await plot(visible, "A03", 1_000_000), "draft", "open");                  // → reserved
  await sale(await plot(visible, "A04", 1_100_000), "cancelled", "open");              // cancelled but not released → reserved
  await sale(await plot(visible, "A05", 1_200_000), "contracted", "open");             // → sold
  await sale(await plot(visible, "A06", 1_300_000), "completed", "open");              // → sold
  await sale(await plot(visible, "A07", 2_800_000), "cancelled", "released");          // released → available
  await plot(visible, "A08", 500_000, null, false);                                    // inactive → left out, even from the starting price
  const mine = (items: Item[]) => items.filter(item => item.slug.endsWith(run)).map(item => item.slug).sort();

  // ---- List: only the published, active Development, priced from its cheapest available active Plot.
  const list = await rpc("web_developments", {});
  assert.equal(list.status, 200, JSON.stringify(list.body));
  const items = list.body as Item[];
  assert.deepEqual(mine(items), [`visible-${run}`]);
  assertNoInternalId(items, "list");
  const card = items.find(item => item.slug === `visible-${run}`)!;
  assert.deepEqual(Object.keys(card).sort(), ["address", "hero", "name", "slug", "starting_price", "tagline"]);
  assert.equal(card.starting_price, 2500000.5);

  // ---- Detail: Plot rows carry code, status and a model slug only; the status follows every case state.
  const detail = await rpc("web_development", { p_slug: ` VISIBLE-${run.toUpperCase()} ` });
  assert.equal(detail.status, 200);
  const page = detail.body as Item;
  assert.deepEqual(Object.keys(page).sort(), ["address", "description", "facilities", "hero", "highlights", "images", "map_url", "name", "plots", "slug",
    "starting_price", "tagline"]);
  assert.deepEqual(page.plots, [
    { code: "A01", house_model_slug: `tvp${run}`, status: "available" },
    { code: "A02", status: "available" },
    { code: "A03", status: "reserved" },
    { code: "A04", status: "reserved" },
    { code: "A05", status: "sold" },
    { code: "A06", status: "sold" },
    { code: "A07", status: "available" },
  ]);
  assertNoInternalId(page, "detail");
  assert.ok(!/price_cents|list_price|customer|lead|phone/i.test(JSON.stringify(page.plots)), "no price or customer field on a Plot");
  for (const slug of [`draft-${run}`, `hidden-${run}`, `off-${run}`, `none-${run}`, `nothing-${run}`]) {
    assert.equal((await rpc("web_development", { p_slug: slug })).body, null, `${slug} is not visible`);
  }

  // ---- No available Plot left → no starting price.
  sql(`update private.sales_units set is_active=false where development_id='${visible}' and code in ('A01','A02','A07')`);
  assert.equal("starting_price" in ((await rpc("web_development", { p_slug: `visible-${run}` })).body as Item), false);

  // ---- Anon reaches nothing else: the private helpers are refused.
  assert.notEqual((await rpc("web_development_json", { p_id: visible, p_full: true })).status, 200);
  assert.notEqual((await rpc("web_plot_status", { p_unit_id: randomUUID() })).status, 200);
} finally {
  const list = (ids: string[]) => ids.map(id => `'${id}'`).join(",") || "null";
  sql(`delete from private.sales_reservations where unit_id in (select id from private.sales_units where development_id in (${list(developments)}));
update private.sales_cases set status='cancelled' where lead_id in (${list(leads)});
delete from private.sales_web_developments where development_id in (${list(developments)});
delete from private.sales_web_house_models where house_model_id in (${list(models)})`);
  if (uploaded.length) assert.equal((await admin.storage.from("website-media").remove(uploaded)).error, null);
}
console.log("web-developments.check: ok");
