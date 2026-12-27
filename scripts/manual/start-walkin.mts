// @ts-expect-error Node runs this script directly.
import { Camera, signInExecutive } from "./capture.mts";

// Start manual, "รับลูกค้า": brand, contact, survey with consent, check and save. Page: manual/src/content/docs/start/walkin.md
// Saves one new Lead each run.
const executive = process.env.MANUAL_USER ?? "admin";
await signInExecutive(executive);

await (await Camera.open(executive)).run(async camera => {
  const { page } = camera;
  const button = (name: string | RegExp) => page.getByRole("button", { name, exact: true });
  const form = page.locator("#lead-form");

  await camera.go("/walkin");
  const brands = page.getByRole("navigation", { name: "เลือกแบรนด์" }).getByRole("link");
  await camera.shot("start-walkin-a", [brands.nth(0), brands.nth(1)]);

  await camera.go("/walkin?brand=BAAN_KUNAPAP");
  await form.locator("[name=first_name]").fill("ณัฐ");
  await form.locator("[name=last_name]").fill("ตัวอย่าง");
  await form.locator("[name=phone]").fill("0000000000");
  await camera.choose(form.locator("[name=owner_id]"), "พนักงานต้อนรับ (ตัวอย่าง)");
  await camera.shot("start-walkin-b", [form.locator("[name=first_name]"), form.locator("[name=phone]"), form.locator("[name=owner_id]"), button("ถัดไป · แบบสอบถาม")], 950);
  await button("ถัดไป · แบบสอบถาม").click();

  const consent = form.locator("[name=survey_consent]");
  await consent.check();
  for (const question of await form.locator("#survey input[type=radio]").evaluateAll(inputs => [...new Set(inputs.map(input => (input as HTMLInputElement).name))].slice(0, 2))) {
    await form.locator(`#survey input[name="${question}"]`).first().check();
  }
  await camera.shot("start-walkin-c", [form.locator("label", { has: page.locator("[name=survey_consent]") }), button("ถัดไป · ตรวจและบันทึก")], 900);
  await button("ถัดไป · ตรวจและบันทึก").click();

  const confirm = form.locator("[name=intake_confirmed]");
  await confirm.check();
  await camera.shot("start-walkin-d", [[button("แก้ข้อมูลติดต่อ"), button("แก้แบบสอบถาม")], form.locator("label", { has: page.locator("[name=intake_confirmed]") }), form.locator("button[type=submit]")], 1000);
  await form.locator("button[type=submit]").click();
  const open = page.getByRole("link", { name: "เปิด Lead" });
  await open.waitFor();
  await camera.shot("start-walkin-e", [page.getByRole("link", { name: "รับลูกค้ารายถัดไป" }), open]);
});
