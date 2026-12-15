import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { localEnvironment } from "./dev-local.mjs";

// ADR 0079 §3 / plan-website-content phase 2 (#124): Plot → House Model link through sales_save_unit, over real PostgREST with a synthetic Executive JWT.
// Local stack only. Like sales-foundation.check, the synthetic rows it creates (models, Development, Plots, Lead, case) are left in place.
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
const email = "plotmodel_executive@staff.taraville.invalid";
const password = `LocalOnly-${randomUUID()}`;
const existing = (await admin.auth.admin.listUsers({ perPage: 1000 })).data.users.find(user => user.email === email);
const created = existing ? await admin.auth.admin.updateUserById(existing.id, { password, email_confirm: true })
  : await admin.auth.admin.createUser({ email, password, email_confirm: true });
assert.equal(created.error, null);
const executiveId = created.data.user!.id;
sql(`update public.staff set role='executive',full_name='Synthetic plotmodel executive',is_active=true where id='${executiveId}'`);
sql(`delete from private.sales_capabilities where staff_id='${executiveId}'`);
const signedIn = await admin.auth.signInWithPassword({ email, password });
assert.equal(signedIn.error, null);
const token = signedIn.data.session!.access_token;

async function rpc(name: string, payload: Record<string, unknown> = {}) {
  const response = await fetch(`${api}/rest/v1/rpc/${name}`, { method: "POST", headers: { apikey, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(payload), signal: AbortSignal.timeout(15000) });
  return { status: response.status, body: await response.json() as Record<string, unknown> };
}
type Result = Awaited<ReturnType<typeof rpc>>;
const ok = (result: Result) => { assert.equal(result.status, 200, JSON.stringify(result.body)); return result.body as Record<string, unknown> & { id: string; version: number }; };
const refused = (result: Result, message: string, label: string) => {
  assert.equal(result.status, 400, `${label}: ${JSON.stringify(result.body)}`);
  assert.equal(result.body.message, message, label);
};

const run = randomUUID().slice(0, 6).toUpperCase();
const modelInput = (brand: string, code: string, active: boolean) => ({ p_id: null, p_expected_version: null, p_brand: brand, p_code: code, p_name: `Synthetic ${code}`,
  p_series: "", p_storeys: null, p_bedrooms: null, p_bathrooms: null, p_parking: null, p_usable_area_m2: null, p_min_land_wah2: null, p_frontage_m: null,
  p_depth_m: null, p_is_active: active, p_request_id: randomUUID() });
const taraville = ok(await rpc("sales_save_house_model", modelInput("TARAVILLE", `TV${run}`, true)));
const bkp = ok(await rpc("sales_save_house_model", modelInput("BAAN_KUNAPAP", `BK${run}`, true)));
const inactive = ok(await rpc("sales_save_house_model", modelInput("TARAVILLE", `OFF${run}`, false)));
const development = ok(await rpc("sales_save_development", { p_id: null, p_expected_version: null, p_name: `Synthetic plot-model ${run}`, p_address: "", p_location: {}, p_land_price_per_wah_cents: null,
  p_is_active: true, p_request_id: randomUUID() }));
const unitInput = { p_id: null, p_expected_version: null, p_development_id: development.id, p_code: "P1", p_details: { model: "typed by hand", land_area: "60" },
  p_list_price_cents: "300000000", p_is_active: true, p_house_model_id: null, p_request_id: randomUUID() };
const details = (id: string) => JSON.parse(sql(`select jsonb_build_object('model',details->>'model','land',details->>'land_area','link',house_model_id) from private.sales_units where id='${id}'`));

// ---- Only an active TARAVILLE model can be linked.
refused(await rpc("sales_save_unit", { ...unitInput, p_house_model_id: bkp.id }), "unit_house_model_invalid", "Baan Kunapap model");
refused(await rpc("sales_save_unit", { ...unitInput, p_house_model_id: inactive.id }), "unit_house_model_invalid", "inactive model");
refused(await rpc("sales_save_unit", { ...unitInput, p_house_model_id: randomUUID() }), "unit_house_model_invalid", "unknown model");

// ---- Linking writes the model code into details.model and keeps the other details.
const linked = ok(await rpc("sales_save_unit", { ...unitInput, p_house_model_id: taraville.id }));
assert.deepEqual(details(linked.id), { model: `TV${run}`, land: "60", link: taraville.id });
const boot = ok(await rpc("sales_bootstrap")) as unknown as { developments: { id: string; units: { id: string; house_model_id: string | null }[] }[] };
assert.equal(boot.developments.find(item => item.id === development.id)?.units.find(item => item.id === linked.id)?.house_model_id, taraville.id);

// ---- A Plot keeps its link after the model is set inactive, but cannot newly take an inactive model.
ok(await rpc("sales_save_house_model", { ...modelInput("TARAVILLE", `TV${run}`, false), p_id: taraville.id, p_expected_version: taraville.version }));
ok(await rpc("sales_save_unit", { ...unitInput, p_id: linked.id, p_expected_version: 1, p_house_model_id: taraville.id, p_list_price_cents: "310000000", p_request_id: randomUUID() }));
const other = ok(await rpc("sales_save_unit", { ...unitInput, p_code: "P2", p_request_id: randomUUID() }));
assert.deepEqual(details(other.id), { model: "typed by hand", land: "60", link: null }, "an unlinked Plot keeps its typed text");
refused(await rpc("sales_save_unit", { ...unitInput, p_id: other.id, p_expected_version: 1, p_house_model_id: taraville.id, p_request_id: randomUUID() }),
  "unit_house_model_invalid", "new link to a now-inactive model");

// ---- Unlinking keeps whatever details the caller sends (the form sends the old text or "").
ok(await rpc("sales_save_unit", { ...unitInput, p_id: linked.id, p_expected_version: 2, p_details: { model: "", land_area: "60" }, p_request_id: randomUUID() }));
assert.deepEqual(details(linked.id), { model: "", land: "60", link: null });

// ---- A case opened from a linked Plot carries the model code in its snapshot (what the Sales Summary reads).
ok(await rpc("sales_save_house_model", { ...modelInput("TARAVILLE", `TV${run}`, true), p_id: taraville.id, p_expected_version: taraville.version + 1 }));
ok(await rpc("sales_save_unit", { ...unitInput, p_id: linked.id, p_expected_version: 3, p_house_model_id: taraville.id, p_request_id: randomUUID() }));
const lead = randomUUID();
sql(`insert into public.leads(id,brand,first_name,last_name,phone,owner_id,created_by,create_request_id,create_payload_hash,privacy_mode)
values('${lead}','TARAVILLE','Synthetic plot-model','HTTP','0000000000','${executiveId}','${executiveId}','${randomUUID()}',repeat('0',64),'synthetic')`);
const sale = ok(await rpc("sales_create_case", { p_lead_id: lead, p_project_id: null, p_unit_id: linked.id, p_customer_id: null, p_request_id: randomUUID() }));
const detail = ok(await rpc("sales_case_detail", { p_case_id: sale.id }));
assert.equal((detail.details as Record<string, unknown>).model, `TV${run}`);
console.log("plot-house-model.check: ok");
