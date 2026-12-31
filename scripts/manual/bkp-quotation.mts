// @ts-expect-error Node runs this script directly.
import { Camera, samplePhoto } from "./capture.mts";
// @ts-expect-error Node runs this script directly.
import { bkpCase, user } from "./bkp-story.mts";

// BKP manual, "ใบเสนอราคา": issue, print, record the customer's acceptance. Page: manual/src/content/docs/bkp/quotation.md
const { id } = await bkpCase("designPaid");

await (await Camera.open(user)).run(async camera => {
  const { page } = camera;
  const main = page.locator("main").last();
  const button = (name: string) => page.getByRole("button", { name, exact: true });

  await camera.go(`/sales/${id}?task=issue-quotation`);
  await page.locator("[name=quotation_price]").fill("1000000");
  await page.locator("[name=confirmed]").check();
  await camera.shot("bkp-quotation-a", [page.locator("[name=quotation_price]"), page.locator("[name=confirmed]"), button("บันทึกเป็นฉบับใหม่")], 1200);
  await button("บันทึกเป็นฉบับใหม่").click();
  await page.waitForURL(url => !url.search.includes("task="), { timeout: 30000 });

  await camera.go(`/sales/${id}?tab=quotation`);
  const view = main.getByRole("link", { name: /ดู \/ พิมพ์/ });
  await camera.shot("bkp-quotation-b", [view, button("บันทึกลูกค้ายอมรับฉบับที่ 1"), main.getByRole("link", { name: "ออกฉบับแก้ไข" })]);
  await camera.go((await view.getAttribute("href"))!);
  await camera.shot("bkp-quotation-c", [button("พิมพ์ / PDF")]);

  await camera.go(`/sales/${id}?tab=quotation`);
  await button("บันทึกลูกค้ายอมรับฉบับที่ 1").click();
  const dialog = page.locator("dialog[open]").last();
  await dialog.locator("input[type=file]").setInputFiles({ name: "chat.png", mimeType: "image/png", buffer: await samplePhoto("ลูกค้ายอมรับ (ตัวอย่าง)") });
  const upload = dialog.getByRole("button", { name: "2. อัปโหลดไฟล์ที่เลือก" });
  const save = dialog.getByRole("button", { name: "บันทึกลูกค้ายอมรับใบเสนอราคาฉบับนี้" });
  await camera.shot("bkp-quotation-d", [dialog.locator("input[type=file]"), upload, dialog.locator("[name=confirmed]"), save], 900);
  await upload.click();
  await dialog.getByText(/อัปโหลดสำเร็จ/).first().waitFor({ timeout: 30000 });
  await dialog.locator("[name=confirmed]").check();
  await save.click();
  await page.waitForFunction(() => !document.querySelector("dialog[open]"), undefined, { timeout: 30000 });
});
