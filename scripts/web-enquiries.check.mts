import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { localEnvironment } from "./dev-local.mjs";

// ADR 0083 / #131 phase 1: web_submit_enquiry over HTTP with the publishable key only. Local stack only.
// The positive path needs a gate row: this script inserts a throwaway one and removes it, and the enquiries it made, at the end.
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
function sql(query: string) {
  return execFileSync("psql", ["-X", "-h", database.hostname, "-p", database.port, "-U", decodeURIComponent(database.username), "-d", database.pathname.slice(1),
    "-v", "ON_ERROR_STOP=1", "-At", "-c", query], { encoding: "utf8", env: { ...process.env, PGPASSWORD: decodeURIComponent(database.password) }, stdio: ["ignore", "pipe", "pipe"] }).trim();
}
async function rpc(name: string, payload: Record<string, unknown>) {
  const response = await fetch(`${api}/rest/v1/rpc/${name}`, { method: "POST", headers: { apikey, Authorization: `Bearer ${apikey}`, "Content-Type": "application/json" },
    body: JSON.stringify(payload), signal: AbortSignal.timeout(15000) });
  return { status: response.status, body: await response.json() as unknown };
}

const gate = `local-check-gate-${randomUUID()}`;
const gateHash = createHash("sha256").update(gate).digest("hex");
const phone = `09${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
const notice = (await rpc("web_privacy_notice_current", { p_brand: "BAAN_KUNAPAP" })).body as { version: string };
const requests: string[] = [];
const submit = (over: Record<string, unknown> = {}, request = randomUUID()) => {
  requests.push(request);
  return rpc("web_submit_enquiry", { p_gate: gate, p_brand: "BAAN_KUNAPAP", p_full_name: "ทดสอบ ระบบ", p_phone: phone, p_line_id: "", p_model_code: "",
    p_message: "", p_notice_version: notice.version, p_ip_hash: null, p_request_id: request, ...over });
};

try {
  // ---- No gate / wrong gate: refused, nothing stored.
  for (const p_gate of [undefined, null, "", "not-the-gate"]) {
    const refused = await submit({ p_gate });
    // A missing parameter finds no function (404); a present but wrong gate is refused by the function itself (42501, 401 for anon).
    assert.equal(refused.status, p_gate === undefined ? 404 : 401, `gate ${String(p_gate)}: ${refused.status} ${JSON.stringify(refused.body)}`);
  }
  assert.equal(sql(`select count(*) from private.web_enquiries where request_id in (${requests.map(id => `'${id}'`).join(",")})`), "0");

  // ---- With a gate row: accepted, only {ok:true} comes back, replay is the same result.
  sql(`insert into private.web_enquiry_gate(hash) values ('${gateHash}')`);
  const request = randomUUID();
  const accepted = await submit({}, request);
  assert.equal(accepted.status, 200, JSON.stringify(accepted.body));
  assert.deepEqual(accepted.body, { ok: true });
  assert.deepEqual((await submit({}, request)).body, { ok: true });
  assert.equal(sql(`select count(*) from private.web_enquiries where request_id = '${request}'`), "1");
  assert.equal((await submit({ p_message: "changed" }, request)).status, 400, "same request id, other payload");

  // ---- Bad input and the rate limit map to HTTP errors.
  assert.equal((await submit({ p_phone: "12ab" })).status, 400);
  assert.equal((await submit({ p_brand: "TARAVILLE" })).status, 400);
  assert.equal((await submit({ p_model_code: "NO-SUCH-MODEL" })).status, 400);
  assert.equal((await submit({ p_phone: phone.replace(/^0/, "+66") })).status, 200);
  assert.equal((await submit({ p_phone: phone })).status, 200);
  assert.equal((await submit({ p_phone: phone })).status, 429, "fourth submission of one number in 24 h");

  // ---- Anon reaches nothing else.
  assert.notEqual((await rpc("web_enquiry_list", {})).status, 200);
  assert.notEqual((await rpc("web_enquiry_convert", { p_id: randomUUID(), p_expected_version: 1, p_contact: {}, p_owner: randomUUID(), p_request_id: randomUUID() })).status, 200);
  const table = await fetch(`${api}/rest/v1/web_enquiries?select=*`, { headers: { apikey, Authorization: `Bearer ${apikey}`, "Accept-Profile": "private" } });
  assert.notEqual(table.status, 200);
} finally {
  const ids = requests.map(id => `'${id}'`).join(",");
  sql(`delete from private.web_enquiries where request_id in (${ids}) or phone_digits = private.web_phone_digits('${phone}')`);
  sql(`delete from private.web_enquiry_gate where hash = '${gateHash}'`);
}
console.log("web-enquiries.check: ok");
