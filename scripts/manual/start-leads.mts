import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
// @ts-expect-error Node runs this script directly.
import { Camera, signInExecutive, sql } from "./capture.mts";

// Start manual, "ลูกค้า (Lead)": the list, the Lead page, survey consent, close and reopen. Page: manual/src/content/docs/start/leads.md
// Runs after start-walkin.mts. Makes its own Lead for the pictures, owned by the Staff account of start-index.mts.
const executive = process.env.MANUAL_USER ?? "admin";
const rpc = await signInExecutive(executive);
const owner = sql("select id from public.staff where full_name='พนักงานต้อนรับ (ตัวอย่าง)'");
const notice = JSON.parse(readFileSync(join(import.meta.dirname, "../../docs/walkin/notices/walkin-live-2026-10-30.1.json"), "utf8"));
const lead = [await rpc("walkin_create_lead_with_privacy", {
  p_request_id: randomUUID(), p_brand: "BAAN_KUNAPAP", p_owner: owner,
  p_contact: { name_title: "", first_name: "มานี", last_name: "ตัวอย่าง", phone: "0000000000", line_id: "" },
  p_survey: { sales_staff: "พนักงานต้อนรับ (ตัวอย่าง)" }, p_notice_version: notice.version,
  p_notice_presented: true, p_followup_requested: true, p_survey_consent: true,
})].flat()[0] as { id: string };

await (await Camera.open(executive)).run(async camera => {
  const { page } = camera;
  const main = page.locator("main");
  const button = (name: string | RegExp) => page.getByRole("button", { name, exact: true });

  await camera.go("/leads");
  await camera.shot("start-leads-a", [
    page.getByRole("navigation", { name: "ขั้นของ Lead" }),
    [page.locator("input[name=q]"), page.locator("select[name=owner]"), main.getByRole("button", { name: /^ตัวกรอง/ })],
    button("ส่งออก CSV"),
  ], 950);

  await camera.go(`/leads/${lead.id}`);
  await camera.shot("start-leads-b", [main.getByRole("link", { name: "แก้ไขข้อมูล" }), button("เพิ่มเติม"), button("เปิดโครงการ").first()], 950);

  await button("เพิ่มเติม").click(); // the window keeps its height: a resize closes the menu
  const item = (name: string) => page.getByRole("dialog", { name: "เพิ่มเติม" }).getByRole("button", { name, exact: true });
  await item("ปิด Lead").waitFor();
  await camera.shot("start-leads-c", [item("เปลี่ยนผู้ดูแล"), item("เปลี่ยนตัวเลือกแบบสอบถาม"), item("ปิด Lead")], 950);

  await camera.go(`/leads/${lead.id}?drawer=survey`);
  const drawer = page.locator("dialog[open]");
  const withdraw = drawer.getByRole("button", { name: "ยืนยันถอนตัวเลือกและล้างคำตอบเพิ่มเติม" });
  await withdraw.scrollIntoViewIfNeeded();
  await camera.shot("start-leads-d", [drawer.getByRole("checkbox", { name: "ยืนยันการถอนตัวเลือกและล้างคำตอบเพิ่มเติม" }), withdraw]);

  await camera.go(`/leads/${lead.id}`);
  await button("เพิ่มเติม").click();
  await item("ปิด Lead").click();
  await page.locator("#close-lead-reason").selectOption("not_interested");
  await page.locator("dialog[open]").getByRole("button", { name: "ปิด Lead", exact: true }).click();
  const reopen = button("เปิด Lead อีกครั้ง");
  await reopen.waitFor();
  await camera.shot("start-leads-e", [reopen]);
  await reopen.click();
  await reopen.waitFor({ state: "detached" });
});
