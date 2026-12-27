// @ts-expect-error Node runs this script directly.
import { Camera, samplePhoto } from "./capture.mts";
// @ts-expect-error Node runs this script directly.
import { bkpCase, today, user } from "./bkp-story.mts";

// BKP manual, "รับชำระ": accept the work, issue the payment notice, record the money, confirm it. Page: manual/src/content/docs/bkp/money.md
const { id } = await bkpCase("signed");

await (await Camera.open(user)).run(async camera => {
  const { page } = camera;
  const main = page.locator("main").last();
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const left = () => page.waitForURL(url => !url.search.includes("task="), { timeout: 30000 });
  const taskLink = async (task: string) => (await main.locator(`a[href*="task=${task}"]`).first().getAttribute("href"))!;
  const photo = async (text: string) => ({ name: "sample.png", mimeType: "image/png", buffer: await samplePhoto(text) });

  await camera.go(`/sales/${id}?tab=money`);
  const accept = main.getByRole("button", { name: "บันทึกตรวจรับ" }).first();
  const issue = main.locator('a[href*="task=issue-invoice"]').last();
  await camera.shot("bkp-money-a", [issue, accept], 1100);
  await accept.click();
  const dialog = page.locator("dialog[open]").last();
  await dialog.locator("[name=acceptance_date]").fill(today);
  await dialog.locator("input[type=file]").setInputFiles(await photo("รูปงานตัวอย่าง"));
  const upload = dialog.getByRole("button", { name: "อัปโหลดหลักฐาน" });
  await upload.click();
  await dialog.getByText(/อัปโหลดสำเร็จ/).first().waitFor({ timeout: 30000 });
  await dialog.locator("[name=note]").fill("ฐานรากและพื้นเรียบร้อย");
  await dialog.locator("[name=inspected]").check();
  await dialog.locator("[name=customer_accepted]").check();
  const save = dialog.getByRole("button", { name: "บันทึกผลตรวจรับงานและลูกค้ายอมรับ" });
  await camera.shot("bkp-money-b", [dialog.locator("[name=acceptance_date]"), dialog.locator("[name=note]"), save], 1200);
  await save.click();
  await page.waitForFunction(() => !document.querySelector("dialog[open]"), undefined, { timeout: 30000 });

  // The deposit of the signing day needs no acceptance.
  await camera.go(`/sales/${id}?tab=money`);
  await camera.go((await main.locator('a[href*="task=issue-invoice"]').first().getAttribute("href"))!);
  await page.locator("[name=due_date]").fill(today);
  await page.locator("[name=confirmed]").check();
  await camera.shot("bkp-money-c", [page.locator("[name=due_date]"), page.locator("[name=confirmed]"), button("ยืนยันออกใบแจ้งชำระ")], 1300);
  await button("ยืนยันออกใบแจ้งชำระ").click();
  await left();

  await camera.go(`/sales/${id}?tab=money`);
  await camera.go(await taskLink("prepare-instalment"));
  await page.getByRole("radio", { name: "โอน" }).check();
  await page.locator("input[type=file]").setInputFiles(await photo("สลิปตัวอย่าง"));
  await page.locator("main button[type=submit]:not([aria-disabled=true])").waitFor();
  const send = main.locator("button[type=submit]").last();
  await camera.shot("bkp-money-d", [page.getByRole("radio", { name: "โอน" }), page.getByText("สลิปโอนเงิน (ต้องแนบ)").locator("xpath=.."), send], 1400);
  await send.click();
  await left();

  await camera.go(`/sales/${id}?tab=money`);
  const review = main.getByRole("button", { name: "ตรวจใบเสร็จและยืนยันรับเงิน" });
  await review.click();
  const open = page.locator("dialog[open]").last();
  await open.locator("[name=funds_confirmed]").check();
  const confirm = open.getByRole("button", { name: /^ยืนยันรับเงิน/ });
  await camera.shot("bkp-money-e", [open.locator("[name=funds_confirmed]"), confirm], 1300);
  await confirm.click();
  await page.waitForFunction(() => !document.querySelector("dialog[open]"), undefined, { timeout: 30000 });
});
