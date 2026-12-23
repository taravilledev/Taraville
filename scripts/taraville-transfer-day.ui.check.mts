import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { chromium } from "playwright-core";
import { localEnvironment } from "./dev-local.mjs";

// The transfer day through the real screens: over-loan tax, settlement paper, a short payment, the rest, and its receipt.
// Needs `npm run dev:local` running and Google Chrome installed. Synthetic fixtures, local stack only; every run makes its own sale.
// Rules and refusals belong in taraville-transfer-day.check.mts and taraville-collection-points.check.mts, which need no browser.
assert.equal(process.argv.length, 2);
const app = "http://127.0.0.1:3100";
const status: Record<string, string> = JSON.parse(execFileSync("supabase", ["status", "--output", "json"], {
  encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
}));
const local = localEnvironment(status);
const database = new URL(status.DB_URL);
assert.equal(database.hostname, "127.0.0.1");
assert.equal(database.port, "54322");
const running = await fetch(`${app}/login`).then(response => response.ok, () => false);
assert.ok(running, "Start the app first: npm run dev:local");

const admin = createClient(local.NEXT_PUBLIC_SUPABASE_URL, status.SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
function sql(query: string) {
  return execFileSync("psql", ["-X", "-h", database.hostname, "-p", database.port, "-U", decodeURIComponent(database.username), "-d", database.pathname.slice(1),
    "-v", "ON_ERROR_STOP=1", "-At", "-c", query], { encoding: "utf8", env: { ...process.env, PGPASSWORD: decodeURIComponent(database.password) }, stdio: ["ignore", "pipe", "pipe"] }).trim();
}

// ---- Fixture: one executive and a signed sale: 1,900,000 baht, 10,000 booked, 1,890,000 left for the transfer day.
const username = "tvtransferui_executive";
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
sql(`update public.staff set role='executive',full_name='Synthetic transfer UI',is_active=true where id='${executive}'`);
const session = await admin.auth.signInWithPassword({ email, password });
assert.equal(session.error, null);
const token = session.data.session?.access_token;
assert.ok(token);
const headers = { apikey: local.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${token}` };
async function rpc(name: string, payload: Record<string, unknown>) {
  const response = await fetch(`${local.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/rpc/${name}`, { method: "POST",
    headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify(payload), signal: AbortSignal.timeout(15000) });
  const body = await response.json() as Record<string, unknown>;
  assert.equal(response.status, 200, `${name}: ${JSON.stringify(body)}`);
  return body;
}
const [development, lead, unit] = [randomUUID(), randomUUID(), randomUUID()];
sql(`insert into private.sales_developments(id,name,created_by) values('${development}','Synthetic transfer UI ${development.slice(0, 8)}','${executive}');
insert into public.leads(id,brand,first_name,last_name,phone,owner_id,created_by,create_request_id,create_payload_hash,privacy_mode)
  values('${lead}','TARAVILLE','Synthetic Transfer','UI','0000000000','${executive}','${executive}','${randomUUID()}',repeat('0',64),'synthetic');
insert into private.sales_units(id,development_id,code,list_price_cents,created_by) values('${unit}','${development}','UI1',190000000,'${executive}')`);
await rpc("sales_save_issuer", { p_brand: "TARAVILLE", p_version: Number(sql("select coalesce((select version from private.sales_issuers where brand='TARAVILLE'),0)")),
  p_request_id: randomUUID(), p_input: { legal_name: "SYNTHETIC DEV ISSUER", address: "Local testing only", contract_text: "SYNTHETIC DEV PROPERTY CONTRACT" } });
sql("update private.sales_issuers set is_synthetic=true where brand='TARAVILLE'");
const sale = String((await rpc("sales_create_case", { p_lead_id: lead, p_project_id: null, p_unit_id: unit, p_customer_id: null, p_request_id: randomUUID() })).id);
const onSale = async (name: string, payload: Record<string, unknown>) => rpc(name, { p_case_id: sale,
  p_version: Number((await rpc("sales_case_detail", { p_case_id: sale })).version), p_request_id: randomUUID(), ...payload });
const summary = (await onSale("sales_save_booking_summary", { p_input: { payment_method: "cash", booking_cents: "1000000", contract_cents: "0", down_cents: "0" } })).document_id;
await onSale("sales_confirm_reservation", { p_summary_id: summary, p_has_id_card: true, p_has_house_registration: true });
await onSale("sales_receive_payment", { p_funds_confirmed: true, p_input: { kind: "booking", amount_cents: "1000000", method: "cash", paid_date: "2026-11-11",
  payer_name: "Synthetic payer", description: "Synthetic booking" } });
const proof = `${sale}/agreement/${randomUUID()}.png`;
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jS1sAAAAASUVORK5CYII=", "base64");
assert.equal((await fetch(`${local.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/sales-evidence/${proof}`, { method: "POST",
  headers: { ...headers, "Content-Type": "image/png", "x-upsert": "false" }, body: new Uint8Array(png).buffer })).status, 200);
await onSale("sales_sign_property_contract", { p_summary_id: summary, p_down_count: 0, p_evidence_path: proof });

// ---- The screens.
const latest = (kind: string) => sql(`select id from private.sales_documents where case_id='${sale}' and kind='${kind}' and state='issued' order by created_at desc, number desc limit 1`);
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ baseURL: app });
page.setDefaultTimeout(15000);
const problems: string[] = [];
page.on("pageerror", error => problems.push(error.message));
page.on("console", message => { if (message.type() === "error") problems.push(message.text()); });
// Columns carry no space between them in the page text, so spaces are left out on both sides.
const bare = (text: string) => text.replace(/\s+/g, "");
const paperShows = async (kind: string, lines: string[]) => {
  await page.goto(`/sales/documents/${latest(kind)}`);
  const text = bare(await page.locator("article").first().innerText());
  for (const line of lines) assert.ok(text.includes(bare(line)), `"${line}" is not on the ${kind}: ${text}`);
};
const submit = async (name: string) => {
  const before = page.url();
  await page.getByRole("button", { name }).click();
  await page.waitForURL(url => url.href !== before);
};
const amount = page.getByLabel("จำนวนเงินรับ (บาท)");
const receive = async () => {
  await page.getByRole("button", { name: "ดูตัวอย่างเอกสาร" }).click();
  await page.getByRole("checkbox", { name: /ตรวจสอบยอด/ }).check();
  await submit("รับเงินและออกใบเสร็จ");
};

try {
  await page.goto("/login");
  await page.getByLabel("ชื่อผู้ใช้").fill(username);
  await page.locator("#password").fill(password);
  await page.getByRole("button", { name: "เข้าสู่ระบบ" }).click();
  await page.waitForURL(url => !url.pathname.startsWith("/login"));

  await page.goto(`/sales/${sale}?task=transfer-amount`);
  await page.getByLabel("ยอดที่กู้เกินราคาซื้อจริง (บาท)").fill("240000");
  assert.equal(await page.getByLabel("ภาษีส่วนต่าง 4.3% (บาท)").inputValue(), "10320.00");
  await page.getByLabel("ค่าโอนกรรมสิทธิ์ (บาท)").fill("20000");
  await page.getByLabel("ค่ามิเตอร์น้ำและไฟฟ้า (บาท)").fill("15000");
  await submit("บันทึกยอดวันโอน");
  await paperShows("settlement", ["ภาษีส่วนต่าง 4.3% (จาก 240,000.00) 10,320.00", "ยอดที่ลูกค้าต้องชำระวันโอน 1,935,320.00"]);
  console.log("ok: the form works out the over-loan tax and the settlement paper adds it");

  await page.goto(`/sales/${sale}?task=receive-transfer-day`);
  await amount.fill("1890000");
  await page.getByRole("group", { name: "ยอดรับไม่ครบ ให้ตัดรายการไหนก่อน" }).getByRole("radio", { name: /ค่าบ้าน/ }).first().check();
  await receive();
  await page.goto(`/sales/${sale}?task=receive-transfer-day`);
  assert.equal(await amount.inputValue(), "45320.00", "house first leaves the charges");
  console.log("ok: a short payment clears the house first and leaves the charges");

  await receive();
  await paperShows("receipt", ["ค่าโอนกรรมสิทธิ์ 20,000.00", "ค่ามิเตอร์น้ำและไฟฟ้า 15,000.00", "ภาษีส่วนต่าง 10,320.00", "รวมทั้งสิ้น (บาท) 45,320.00"]);
  assert.equal(sql(`select sum((private.sales_invoice_totals(i.id)->>'outstanding_cents')::bigint) from private.sales_invoices i where i.case_id='${sale}' and i.cancelled_at is null`), "0");
  console.log("ok: the rest is received and its receipt lists every charge");
  assert.deepEqual(problems, [], "no page or console errors");
  console.log("PASS: Taraville transfer day in the browser");
} catch (error) {
  const screenshot = join(tmpdir(), "taraville-transfer-day-ui.png");
  await page.screenshot({ path: screenshot }).catch(() => {});
  console.error(`FAIL at ${new URL(page.url()).pathname}${new URL(page.url()).search}, screenshot ${screenshot}`);
  throw error;
} finally {
  await browser.close();
}
