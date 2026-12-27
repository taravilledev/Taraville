import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { chromium } from "playwright-core";
import { localEnvironment } from "./dev-local.mjs";

// Shared by the *.ui.check.mts files: a signed-in executive, a fresh 1,900,000-baht Taraville sale and a browser.
// Local stack only, synthetic fixtures. Needs `npm run dev:local` running and Google Chrome installed.
// Run one check at a time: they share the Taraville issuer settings and the executive's password.
assert.equal(process.argv.length, 2);
const app = "http://127.0.0.1:3100";
const status: Record<string, string> = JSON.parse(execFileSync("supabase", ["status", "--output", "json"], {
  encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
}));
const local = localEnvironment(status);
export const api = local.NEXT_PUBLIC_SUPABASE_URL;
const database = new URL(status.DB_URL);
assert.equal(database.hostname, "127.0.0.1");
assert.equal(database.port, "54322");
const running = await fetch(`${app}/login`).then(response => response.ok, () => false);
assert.ok(running, "Start the app first: npm run dev:local");

const admin = createClient(local.NEXT_PUBLIC_SUPABASE_URL, status.SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
export function sql(query: string) {
  return execFileSync("psql", ["-X", "-h", database.hostname, "-p", database.port, "-U", decodeURIComponent(database.username), "-d", database.pathname.slice(1),
    "-v", "ON_ERROR_STOP=1", "-At", "-c", query], { encoding: "utf8", env: { ...process.env, PGPASSWORD: decodeURIComponent(database.password) }, stdio: ["ignore", "pipe", "pipe"] }).trim();
}

// ---- Fixture.
const username = "tvui_executive";
const email = `${username}@staff.taraville.invalid`;
const password = `LocalOnly-${randomUUID()}`;
const listed = await admin.auth.admin.listUsers({ perPage: 1000 });
assert.equal(listed.error, null);
const existing = listed.data.users.find(user => user.email === email);
const saved = existing ? await admin.auth.admin.updateUserById(existing.id, { password, email_confirm: true })
  : await admin.auth.admin.createUser({ email, password, email_confirm: true });
assert.equal(saved.error, null);
const executive = saved.data.user?.id;
assert.ok(executive && /^[\da-f-]{36}$/.test(executive));
sql(`update public.staff set role='executive',full_name='Synthetic UI check',is_active=true where id='${executive}'`);
const session = await admin.auth.signInWithPassword({ email, password });
assert.equal(session.error, null);
const token = session.data.session?.access_token;
assert.ok(token);
export const headers = { apikey: local.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${token}` };
async function rpc(name: string, payload: Record<string, unknown>) {
  const response = await fetch(`${local.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/rpc/${name}`, { method: "POST",
    headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify(payload), signal: AbortSignal.timeout(15000) });
  const body = await response.json() as Record<string, unknown>;
  assert.equal(response.status, 200, `${name}: ${JSON.stringify(body)}`);
  return body;
}
const [development, lead, unit] = [randomUUID(), randomUUID(), randomUUID()];
sql(`insert into private.sales_developments(id,name,created_by) values('${development}','Synthetic UI check ${development.slice(0, 8)}','${executive}');
insert into public.leads(id,brand,first_name,last_name,phone,owner_id,created_by,create_request_id,create_payload_hash,privacy_mode)
  values('${lead}','TARAVILLE','Synthetic UI','Check','0000000000','${executive}','${executive}','${randomUUID()}',repeat('0',64),'synthetic');
insert into private.sales_units(id,development_id,code,list_price_cents,created_by) values('${unit}','${development}','UI1',190000000,'${executive}')`);
await rpc("sales_save_issuer", { p_brand: "TARAVILLE", p_version: Number(sql("select coalesce((select version from private.sales_issuers where brand='TARAVILLE'),0)")),
  p_request_id: randomUUID(), p_input: { legal_name: "SYNTHETIC DEV ISSUER", address: "Local testing only", contract_text: "SYNTHETIC DEV PROPERTY CONTRACT\nSYNTHETIC ติดต่อกัน .......... งวด" } });
sql("update private.sales_issuers set is_synthetic=true where brand='TARAVILLE'");
export const sale = String((await rpc("sales_create_case", { p_lead_id: lead, p_project_id: null, p_unit_id: unit, p_customer_id: null, p_request_id: randomUUID() })).id);
export const onSale = async (name: string, payload: Record<string, unknown>) => rpc(name, { p_case_id: sale,
  p_version: Number((await rpc("sales_case_detail", { p_case_id: sale })).version), p_request_id: randomUUID(), ...payload });
export const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jS1sAAAAASUVORK5CYII=", "base64");

// ---- The screens.
const latest = (kind: string) => sql(`select id from private.sales_documents where case_id='${sale}' and kind='${kind}' and state in ('issued','signed') order by created_at desc, number desc limit 1`);
const browser = await chromium.launch({ channel: "chrome" });
export const page = await (await browser.newContext({ baseURL: app })).newPage();
page.setDefaultTimeout(15000);
const problems: string[] = [];
page.on("pageerror", error => problems.push(error.message));
page.on("console", message => { if (message.type() === "error") problems.push(message.text()); });
// Columns carry no space between them in the page text, so spaces are left out on both sides.
const bare = (text: string) => text.replace(/\s+/g, "");
export const paperShows = async (kind: string, lines: string[]) => {
  await page.goto(`/sales/documents/${latest(kind)}`);
  await page.locator("article").first().waitFor();
  const text = bare((await page.locator("article").allInnerTexts()).join("")); // the sale contract is several sheets
  for (const line of lines) assert.ok(text.includes(bare(line)), `"${line}" is not on the ${kind}: ${text}`);
};
export const submit = async (name: string) => {
  const before = page.url();
  await page.getByRole("button", { name }).click();
  await page.waitForURL(url => url.href !== before);
};
export const amount = page.getByLabel("จำนวนเงินรับ (บาท)");
export const receive = async () => {
  await page.getByRole("checkbox", { name: /ได้รับเงินจริงแล้ว/ }).check();
  await submit("รับเงินและออกใบเสร็จ");
};

/** Opens a task and waits until React runs its forms: the script is faster than a person, and input typed before that is lost. */
export async function openTask(task: string) {
  await page.goto(`/sales/${sale}?task=${task}`, { waitUntil: "networkidle" });
  await page.waitForFunction(() => [...document.querySelectorAll("main form")].every(form => Object.keys(form).some(key => key.startsWith("__reactProps"))));
}

/** No dead place on a paper being filled in: every word is typed, opens the form that keeps it, or says why it cannot change (ADR 0096). */
export async function everyWordAnswers() {
  const words = page.locator("article [data-go]"), count = await words.count();
  assert.ok(count, "the paper has words to press");
  const closed = await page.locator("dialog, [data-slot=popover-content]").count();
  for (let index = 0; index < count; index++) {
    await words.nth(index).press("Enter");
    await page.waitForFunction(() => document.querySelector("dialog[open], [data-slot=popover-content]") || document.activeElement?.matches("article input"));
    await page.keyboard.press("Escape");
    await page.waitForFunction(rest => document.querySelectorAll("dialog, [data-slot=popover-content]").length === rest && document.activeElement?.closest("article"), closed); // gone, and back on the paper
  }
}
export const panel = page.getByRole("dialog");
/** Presses a word on the paper, changes one field in the form that opens over it, saves, and waits until the paper shows it. */
export async function changeWord(word: string, field: string, value: string, save: string) {
  await page.locator(`[data-go="${word}"]`).first().click();
  await panel.getByLabel(field, { exact: true }).fill(value);
  await panel.getByRole("button", { name: save }).click();
  await panel.waitFor({ state: "detached" });
  await page.locator("[data-hit]").first().waitFor();
}

/** Signs in, runs the walk, and fails on any page or console error; a failure leaves a screenshot. */
export async function walk(name: string, steps: () => Promise<void>) {
  try {
    await page.goto("/login");
    await page.getByLabel("ชื่อผู้ใช้").fill(username);
    await page.locator("#password").fill(password);
    await page.getByRole("button", { name: "เข้าสู่ระบบ" }).click();
    await page.waitForURL(url => !url.pathname.startsWith("/login"));
    await steps();
    assert.deepEqual(problems, [], "no page or console errors");
    console.log(`PASS: ${name}`);
  } catch (error) {
    const screenshot = join(tmpdir(), "taraville-ui-check.png");
    await page.screenshot({ path: screenshot }).catch(() => {});
    console.error(`FAIL at ${new URL(page.url()).pathname}${new URL(page.url()).search}, screenshot ${screenshot}`);
    throw error;
  } finally {
    await browser.close();
  }
}
