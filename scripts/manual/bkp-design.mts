// @ts-expect-error Node runs this script directly.
import { Camera, samplePhoto } from "./capture.mts";
// @ts-expect-error Node runs this script directly.
import { bkpCase, today, user } from "./bkp-story.mts";

// BKP manual, "ค่าออกแบบ": package, payment notice, money in. Page: manual/src/content/docs/bkp/design.md
const { id } = await bkpCase("details");

await (await Camera.open(user)).run(async camera => {
  const { page } = camera;
  const button = (name: string) => page.getByRole("button", { name, exact: true });

  await camera.go(`/sales/${id}?task=design`);
  await page.getByRole("radio", { name: "ต่ำกว่า 150 ตร.ม." }).check();
  await camera.shot("bkp-design-a", [page.getByRole("radio", { name: "ต่ำกว่า 150 ตร.ม." }), page.locator("[name=usable_area]").last(), button("บันทึกค่าออกแบบ")], 2000);
  await button("บันทึกค่าออกแบบ").click();
  await page.waitForURL(url => !url.search.includes("task="), { timeout: 30000 });

  await camera.go(`/sales/${id}?tab=design`);
  await camera.shot("bkp-design-b", [page.locator("main").last().getByRole("link", { name: "ส่งมอบแล้ว · ออกใบแจ้งชำระ" })], 1100);

  await camera.go(`/sales/${id}?task=issue-design-invoice&row=1`);
  await page.locator("[name=due_date]").fill(today);
  await page.locator("[name=before]").check();
  await page.locator("[name=confirmed]").check();
  await camera.shot("bkp-design-c", [[page.locator("[name=before]"), page.locator("[name=confirmed]")], button("ยืนยันออกใบแจ้งชำระ")], 1900);
  await button("ยืนยันออกใบแจ้งชำระ").click();
  await page.waitForURL(url => !url.search.includes("task=issue"), { timeout: 30000 });

  // The notice just issued: its cancel screen is photographed and left as it is, then the money is recorded.
  await camera.go(`/sales/${id}?tab=design`);
  const link = (task: string) => page.locator(`main a[href*="task=${task}&"]`).last();
  const cancel = await link("cancel-design-invoice").getAttribute("href");
  const receive = await link("prepare-design-payment").getAttribute("href");
  await camera.go(cancel!);
  await page.locator("[name=reason]").fill("วันครบกำหนดผิด");
  await page.locator("[name=confirmed]").check();
  await camera.shot("bkp-design-e", [page.locator("[name=reason]"), page.locator("[name=confirmed]"), button("ยืนยันยกเลิกใบแจ้งชำระ")], 1900);

  await camera.go(receive!);
  await page.getByRole("radio", { name: "โอน" }).check();
  await page.locator("input[type=file]").setInputFiles({ name: "slip.png", mimeType: "image/png", buffer: await samplePhoto("สลิปตัวอย่าง") });
  await page.locator("main button[type=submit]:not([aria-disabled=true])").waitFor();
  await camera.shot("bkp-design-d", [page.getByRole("radio", { name: "โอน" }), page.getByText("สลิปโอนเงิน (ต้องแนบ)").locator("xpath=.."), button("ส่งรายการรับเงินเพื่อตรวจยืนยัน")], 1900);
  await button("ส่งรายการรับเงินเพื่อตรวจยืนยัน").click();
  await page.waitForURL(url => !url.search.includes("task=prepare"), { timeout: 30000 });
});
