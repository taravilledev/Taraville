import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { chromium } from "playwright-core";
import { localEnvironment } from "./dev-local.mjs";

// ADR 0092 in the browser, as a salesperson: choose free design, undo it, lock the contract, and read the wording on screen and in print.
// Local stack only, synthetic fixtures. Needs `npm run dev:local` running and Google Chrome installed.
const app = "http://127.0.0.1:3100";
const status: Record<string, string> = JSON.parse(execFileSync("supabase", ["status", "--output", "json"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }));
const local = localEnvironment(status);
const api = local.NEXT_PUBLIC_SUPABASE_URL;
assert.equal(new URL(api).port, "54321", "Local Docker only");
const sql = (query: string) => execFileSync("docker", ["exec", "supabase_db_Taraville_pj", "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-At", "-c", query],
  { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const admin = createClient(api, status.SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const username = "bkpui_sale";
const email = `${username}@staff.taraville.invalid`;
const password = `LocalOnly-${randomUUID()}`;
const listed = await admin.auth.admin.listUsers({ perPage: 1000 });
assert.equal(listed.error, null);
const existing = listed.data.users.find(user => user.email === email);
const account = existing ? await admin.auth.admin.updateUserById(existing.id, { password, email_confirm: true })
  : await admin.auth.admin.createUser({ email, password, email_confirm: true });
assert.equal(account.error, null);
const actor = account.data.user!.id;
sql(`update public.staff set role='sale',full_name='Synthetic BKP UI check',is_active=true where id='${actor}'`);
const session = await admin.auth.signInWithPassword({ email, password });
assert.equal(session.error, null);
const headers = { apikey: local.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${session.data.session!.access_token}` };
async function rpc(name: string, input: Record<string, unknown>) {
  const response = await fetch(`${api}/rest/v1/rpc/${name}`, { method: "POST", headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ ...input, p_request_id: randomUUID() }), signal: AbortSignal.timeout(15000) });
  const body = await response.json();
  assert.equal(response.status, 200, `${name}: ${JSON.stringify(body)}`);
  return body;
}

const lead = randomUUID();
sql(`insert into public.leads(id,brand,first_name,last_name,phone,owner_id,created_by,create_request_id,create_payload_hash,privacy_mode)
  values('${lead}','BAAN_KUNAPAP','Synthetic Free','Design','0000000000','${actor}','${actor}','${randomUUID()}',repeat('0',64),'synthetic')`);
const project = await rpc("walkin_open_project", { p_lead_id: lead, p_expected_version: 1 });
const { id } = await rpc("sales_create_case", { p_lead_id: lead, p_project_id: project.id, p_unit_id: null, p_customer_id: null });
const plan = () => sql(`select tier,usable_area,total_cents,instalments::text from private.sales_design_plans where case_id='${id}'`);
const version = () => Number(sql(`select version from private.sales_cases where id='${id}'`));

const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ baseURL: app, viewport: { width: 1440, height: 1000 } });
page.setDefaultTimeout(8000);
const problems: string[] = [];
page.on("pageerror", error => problems.push(error.message));
page.on("console", message => { if (message.type() === "error") problems.push(message.text()); });
const shot = (name: string) => page.screenshot({ path: join(tmpdir(), `bkp-free-design-${name}.png`) });
const pdf = async (name: string) => { await page.pdf({ path: join(tmpdir(), `bkp-free-design-${name}.pdf`), preferCSSPageSize: true, printBackground: true }); };
const form = page.getByRole("dialog");
// The whole card is the label's click area, so a person clicks the label, never the radio itself.
const pick = (name: string) => form.locator("label", { hasText: name }).first().click();
async function openDrawer(button: string) {
  await page.goto(`/sales/${id}?tab=design`, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: button }).click();
}
async function save(expected: string) {
  await page.getByRole("button", { name: "บันทึกค่าออกแบบ" }).click();
  await assert.doesNotReject(async () => { for (let tries = 0; plan() !== expected; tries++) {
    if (tries > 40) throw new Error(`plan is ${plan()}, expected ${expected}`); await page.waitForTimeout(250); } });
  await form.waitFor({ state: "hidden" });
}
const body = () => page.locator("main").innerText();
try {
  await page.goto("/login");
  await page.getByLabel("ชื่อผู้ใช้").fill(username);
  await page.locator("#password").fill(password);
  await page.getByRole("button", { name: "เข้าสู่ระบบ" }).click();
  await page.waitForURL(url => !url.pathname.startsWith("/login"));

  // Free can be picked first, then the area; the area package stays the way back.
  await openDrawer("กำหนดค่าออกแบบ");
  await pick("ออกแบบฟรี");
  await form.getByLabel("พื้นที่ใช้สอยจริง").fill("60");
  assert.match(await form.innerText(), /ราคาปกติ \(ต่ำกว่า 150 ตร\.ม\.\)/);
  await form.getByRole("radio", { name: "ออกแบบฟรี" }).scrollIntoViewIfNeeded();
  await shot("drawer");
  await save('under150|60.000|0|["0", "0", "0"]');
  await page.reload({ waitUntil: "networkidle" });
  const free = await body();
  for (const text of ["ออกแบบฟรี · ต่ำกว่า 150 ตร.ม.", "ไม่มีงวดเรียกเก็บ", "จัดทำใบเสนอราคา"]) assert.ok(free.includes(text), `"${text}" missing: ${free}`);
  assert.doesNotMatch(free, /ออกใบแจ้งชำระค่าออกแบบงวดที่|งวด 1\/3/);
  await shot("saved");

  // The drawer fits a phone and reopens on the saved choice.
  await page.setViewportSize({ width: 390, height: 844 });
  await openDrawer("เปลี่ยนแพ็กเกจ");
  assert.equal(await form.getByRole("radio", { name: "ออกแบบฟรี" }).isChecked(), true);
  assert.equal(await form.evaluate(element => element.scrollWidth <= element.clientWidth), true, "no sideways scroll on a phone");
  await form.getByRole("radio", { name: "ออกแบบฟรี" }).scrollIntoViewIfNeeded();
  await shot("phone");
  await page.setViewportSize({ width: 1440, height: 1000 });

  // Back to the paid package: its standard instalments return, not the zeros.
  await openDrawer("เปลี่ยนแพ็กเกจ");
  await pick("ต่ำกว่า 150");
  assert.equal(await form.getByRole("checkbox", { name: "ปรับยอดงวด" }).isChecked(), false);
  await save('under150|60.000|1200000|["350000", "350000", "500000"]');
  await page.reload({ waitUntil: "networkidle" });
  assert.match(await body(), /งวด 1\/3/);

  // Free over 300 sq m has no standard price and can still go back to a custom fee.
  await openDrawer("เปลี่ยนแพ็กเกจ");
  await form.getByLabel("พื้นที่ใช้สอยจริง").fill("350");
  await pick("ออกแบบฟรี");
  await save('custom|350.000|0|["0", "0", "0"]');
  await openDrawer("เปลี่ยนแพ็กเกจ");
  await pick("กำหนดแพ็กเกจเฉพาะงาน");
  assert.equal(await form.getByLabel("ส่งมอบแบบแปลน (บาท)").first().inputValue(), "", "A custom fee starts blank, not zero");
  await pick("ออกแบบฟรี");
  await form.getByLabel("พื้นที่ใช้สอยจริง").fill("60");
  await save('under150|60.000|0|["0", "0", "0"]');

  await page.goto(`/sales/${id}?tab=money`, { waitUntil: "networkidle" });
  assert.doesNotMatch(await body(), /ออกใบแจ้งชำระ/, "Nothing to bill in the money tab");
  await shot("money");

  const wording = "ออกแบบให้โดยไม่คิดค่าใช้จ่าย";
  const quote = await rpc("sales_issue_quotation", { p_case_id: id, p_version: version(), p_input: {
    house: { model: "Synthetic", stories: "1", bedrooms: "2", kitchens: "1", bathrooms: "1", usable_area: "60" }, total_cents: "96000000",
    spec_rows: [{ item: "Synthetic item", detail: "Synthetic scope", note: "" }], exclusions: ["Synthetic condition"],
    paper: { schema_version: 1, customer_name: "Synthetic Free Design", customer_phone: "0000000001", customer_address: "Synthetic", site_address: "Synthetic site",
      salesperson: "Synthetic", manager: "", work_type: "รับสร้างบ้าน", document_date: "2026-12-23", footnote: "" } } });
  await page.goto(`/sales/documents/${quote.document_id}`, { waitUntil: "networkidle" });
  assert.ok((await body()).includes(wording), "quotation wording");
  assert.doesNotMatch(await body(), /ค่าออกแบบเรียกเก็บแยก/);
  await pdf("quotation");
  const proof = `${id}/agreement/${randomUUID()}.png`;
  const upload = await fetch(`${api}/storage/v1/object/sales-evidence/${proof}`, { method: "POST", headers: { ...headers, "Content-Type": "image/png" },
    body: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jS1sAAAAASUVORK5CYII=", "base64") });
  assert.equal(upload.status, 200, await upload.text());
  await rpc("sales_accept_quotation", { p_document_id: quote.document_id, p_version: quote.version, p_evidence_path: proof });

  await page.goto(`/sales/${id}?task=prepare-contract`, { waitUntil: "networkidle" });
  const wizard = await body();
  assert.ok(wizard.includes(wording), `contract form wording: ${wizard}`);
  assert.doesNotMatch(wizard, /ค่าออกแบบชำระแยกตาม|ค่าออกแบบเรียกเก็บแยก/);
  await shot("contract-form");
  const draft = await rpc("sales_save_contract_draft", { p_case_id: id, p_version: version(), p_quotation_id: quote.document_id, p_document_id: null, p_document_version: null,
    p_input: { customer: { full_name: "Synthetic Free Design", phone: "0000000001", site_address: "Synthetic site" }, start_date: "2026-12-23",
      schedule: [1000, 9000].map((basis_points, index) => ({ basis_points, label: `Synthetic ${index}`, progress_percent: index ? 100 : null, work_description: "Synthetic" })),
      contract_paper: { schema_version: 1, signing_place: "Synthetic office", signing_date: "2026-12-23", employer_address: "Synthetic", employer_national_id: "",
        contractor_name: "Synthetic contractor", contractor_address: "Synthetic", contractor_representative: "Synthetic", contractor_national_id: "",
        witness_1: "", witness_2: "", duration_days: "180", extra_clauses: ["Synthetic clause"], conditions: "", notes: "" } } });
  await page.goto(`/sales/${id}?task=lock-contract&row=${draft.document_id}`, { waitUntil: "networkidle" });
  assert.ok((await body()).includes(wording), "the lock page shows the wording before the number is issued");
  await page.getByRole("checkbox", { name: "ตรวจข้อมูลและพร้อมพิมพ์ให้ลงนาม" }).check();
  await page.getByRole("button", { name: "ล็อกและออกเลขสัญญา" }).click();
  const contractState = () => sql(`select state from private.sales_documents where id='${draft.document_id}'`);
  for (let tries = 0; contractState() !== "awaiting_signature"; tries++) { assert.ok(tries < 40, `contract is ${contractState()}`); await page.waitForTimeout(250); }

  // The issued contract keeps its wording after the package goes back to a paid one.
  const contractReads = async () => {
    await page.goto(`/sales/documents/${draft.document_id}`, { waitUntil: "networkidle" });
    assert.equal(await page.locator("article").count(), 3, "three contract sheets");
    assert.equal((await body()).split(wording).length - 1, 2, `clause 2.1 and the payment summary: ${await body()}`);
    assert.doesNotMatch(await body(), /ค่าออกแบบชำระแยกตาม/);
    assert.match(await body(), /ทั้งนี้งวดมัดจำเป็นไปตามเงื่อนไขของรายการนั้น/);
  };
  await contractReads();
  await shot("contract");
  await pdf("contract");
  await rpc("sales_save_design_plan", { p_case_id: id, p_version: version(), p_input: { usable_area: "60", tier: "under150", note: "" } });
  await contractReads();

  // Without the right to prepare money there is no way to change the package.
  sql(`insert into private.sales_capabilities(staff_id,action,enabled,scope,changed_by) values('${actor}','financial.prepare',false,'all','${actor}') on conflict (staff_id,action) do update set enabled=false`);
  await page.goto(`/sales/${id}?tab=design`, { waitUntil: "networkidle" });
  const canChange = await page.getByRole("button", { name: "เปลี่ยนแพ็กเกจ" }).count();
  sql(`delete from private.sales_capabilities where staff_id='${actor}' and action='financial.prepare'`);
  assert.equal(canChange, 0);

  assert.deepEqual(problems, [], "no page or console errors");
  console.log(`PASS: free design from package to contract (case ${id})`);
} catch (error) {
  await shot("fail");
  console.error(`FAIL at ${page.url()}, screenshots in ${tmpdir()}`);
  throw error;
} finally {
  await browser.close();
}
