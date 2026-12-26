import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { chromium } from "playwright-core";
import { localEnvironment } from "./dev-local.mjs";

// A quotation or contract prints one A4 page per sheet, with or without the status bar above the first sheet.
// Local stack only, read-only on documents: takes the newest local one of each kind. Needs `npm run dev:local` and Google Chrome.
const status: Record<string, string> = JSON.parse(execFileSync("supabase", ["status", "--output", "json"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }));
const api = localEnvironment(status).NEXT_PUBLIC_SUPABASE_URL;
assert.equal(new URL(api).port, "54321", "Local Docker only");
const sql = (query: string) => execFileSync("docker", ["exec", "supabase_db_Taraville_pj", "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-At", "-c", query],
  { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const admin = createClient(api, status.SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const username = "bkpui_executive";
const email = `${username}@staff.taraville.invalid`;
const password = `LocalOnly-${randomUUID()}`;
const listed = await admin.auth.admin.listUsers({ perPage: 1000 });
assert.equal(listed.error, null);
const existing = listed.data.users.find(user => user.email === email);
const account = existing ? await admin.auth.admin.updateUserById(existing.id, { password, email_confirm: true })
  : await admin.auth.admin.createUser({ email, password, email_confirm: true });
assert.equal(account.error, null);
sql(`update public.staff set role='executive',full_name='Synthetic BKP UI check',is_active=true where id='${account.data.user!.id}'`);

const newest = (where: string, brand = "BAAN_KUNAPAP") => sql(`select d.id from private.sales_documents d join private.sales_cases c on c.id=d.case_id
  where c.brand='${brand}' and ${where} order by d.created_at desc limit 1`);
const papers = {
  quotation: newest("d.kind='quotation' and d.payload ? 'paper'"),
  "short contract": newest("d.kind='contract' and d.payload ? 'contract_paper' and jsonb_array_length(d.payload->'schedule') < 6"),
  "contract with the default six instalments": newest("d.kind='contract' and d.payload ? 'contract_paper' and jsonb_array_length(d.payload->'schedule') = 6"),
  "cancelled receipt": newest("d.kind='receipt' and d.state='cancelled'"),
  "booking contract": newest("d.kind='booking' and d.state='issued'", "TARAVILLE"),
};
const bars = { "no status bar": null, "one line": "ยกเลิกแล้ว · ถูกแทนที่โดยฉบับที่ 3",
  "two lines": `ข้อมูลทดสอบ · ไม่ใช่เอกสารธุรกรรมจริง · ยกเลิกแล้ว · ${"ลูกค้าขอเปลี่ยนแบบบ้านและราคา ".repeat(3)}` };

const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ baseURL: "http://127.0.0.1:3100" });
page.setDefaultTimeout(15000);
const failures: string[] = [];
try {
  await page.goto("/login");
  await page.getByLabel("ชื่อผู้ใช้").fill(username);
  await page.locator("#password").fill(password);
  await page.getByRole("button", { name: "เข้าสู่ระบบ" }).click();
  await page.waitForURL(url => !url.pathname.startsWith("/login"));
  // The printout of a contract waiting to be signed is the one the customer signs: those words stay on screen.
  const waiting = newest("d.kind='contract' and d.state='awaiting_signature'");
  assert.ok(waiting, "No local contract waiting to be signed: create one first");
  await page.goto(`/sales/documents/${waiting}`, { waitUntil: "networkidle" });
  const words = page.locator("main > [role=status]").getByText("รอลงนาม");
  assert.ok(await words.isVisible(), "the bar says it on screen");
  await page.emulateMedia({ media: "print" });
  assert.ok(!await words.isVisible(), "the signed sheet does not say it");
  await page.emulateMedia({ media: null });
  for (const [paper, id] of Object.entries(papers)) {
    assert.ok(id, `No local ${paper}: create one first`);
    for (const [bar, text] of Object.entries(bars)) {
      // A booking contract to sign has no bar. A cancelled one may run to a second page.
      if (paper === "booking contract" && text !== null) continue;
      await page.goto(`/sales/documents/${id}`, { waitUntil: "networkidle" });
      const statusBar = page.locator("main > [role=status]").first(); // a booking may have a second one, the list of blanks that never prints
      await statusBar.evaluate((element, value) => { if (value === null) return element.remove(); element.textContent = value; element.removeAttribute("data-screen-only"); }, text);
      // Real instalments carry a line of work description under the label, and the last one runs to two.
      if (paper.includes("six")) await page.locator("article").last().locator("tbody tr td:nth-child(3)")
        .evaluateAll(cells => cells.forEach((cell, index) => cell.append(document.createElement("br"),
          `งานฐานราก เสา คาน และพื้นชั้นล่างแล้วเสร็จ${index === cells.length - 1 ? " ทดสอบระบบและส่งมอบบ้านให้ผู้ว่าจ้าง" : ""}`)));
      const sheets = await page.locator("article").count();
      const pdf = (await page.pdf({ preferCSSPageSize: true, printBackground: true })).toString("latin1");
      const pages = (pdf.match(/\/Type\s*\/Page\b/g) ?? []).length;
      console.log(`${pages === sheets ? "ok  " : "FAIL"} ${paper}, ${bar}: ${sheets} sheets, ${pages} pages`);
      if (pages !== sheets) failures.push(`${paper}, ${bar}`);
    }
  }
} finally {
  await browser.close();
}
assert.deepEqual(failures, [], "one page per sheet");
console.log("PASS: every sheet prints on its own page");
