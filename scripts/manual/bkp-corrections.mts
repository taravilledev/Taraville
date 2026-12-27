// @ts-expect-error Node runs this script directly.
import { Camera, signInExecutive } from "./capture.mts";
// @ts-expect-error Node runs this script directly.
import { bkpCase, user } from "./bkp-story.mts";

// BKP manual, "เมื่อต้องแก้หรือยกเลิก". Page: manual/src/content/docs/bkp/corrections.md
// A refund is requested by one person and approved by another, so a second executive is needed.
const second = "manualbkp2";
await signInExecutive(second, "ผู้บริหารคนที่สอง (ตัวอย่าง)");
const { id } = await bkpCase("signed");

await (await Camera.open(user)).run(async camera => {
  const { page } = camera;
  const main = page.locator("main").last();
  const button = (name: string) => page.getByRole("button", { name, exact: true });

  await camera.go(`/sales/${id}?tab=overview`);
  await button("จัดการโครงการ").click();
  await page.waitForTimeout(500);
  const item = (name: RegExp) => page.getByText(name).last();
  await camera.shot("bkp-corrections-a", [button("จัดการโครงการ"), item(/^แก้ไขสัญญา$/), item(/^บันทึกข้อตกลงปิดงาน$/), item(/^ยกเลิกโครงการ$/)]);

  await camera.go(`/sales/${id}?tab=money`);
  await camera.go((await main.locator('a[href*="task=fix-receipt"]').first().getAttribute("href"))!);
  await page.locator("[name=reason]").fill("พิมพ์รายละเอียดผิด");
  await page.locator("textarea[name=description]").fill("ค่าออกแบบ งวดที่ 1 (แบบแปลน)");
  await page.locator("[name=confirmed]").check();
  await camera.shot("bkp-corrections-b", [page.locator("textarea[name=description]"), page.locator("[name=reason]"), main.locator("button[type=submit]").last()], 1000);

  await camera.go(`/sales/${id}?task=amend`);
  const gross = page.locator("[name^=gross_]");
  await gross.nth(1).fill("350000");
  await gross.nth(2).fill("250000");
  await page.locator("[name=work_changed]").first().check();
  await page.locator("[name=reason]").fill("ตกลงปรับยอดงวดตามลำดับงาน");
  await camera.shot("bkp-corrections-c", [gross.nth(1), page.locator("[name=reason]"), main.locator("button[type=submit]").last()], 1300);

  await camera.go(`/sales/${id}?tab=money`);
  await main.getByRole("button", { name: "ขอคืนเงิน", exact: true }).click();
  const drawer = page.locator("dialog[open]").last();
  await drawer.locator("select").selectOption({ index: 1 });
  await page.locator("[name=amount]").fill("2000");
  await page.locator("[name=reason]").last().fill("ลูกค้าขอยกเลิกงานออกแบบบางส่วน");
  const send = button("ส่งคำขอคืนเงิน");
  await send.click();
  await page.getByText("ลูกค้าขอยกเลิกงานออกแบบบางส่วน").first().waitFor({ timeout: 30000 });
});

await (await Camera.open(second)).run(async camera => {
  const { page } = camera;
  const main = page.locator("main").last();
  await camera.go(`/sales/${id}?tab=money`);
  await main.getByRole("button", { name: "พิจารณาคืนเงิน", exact: true }).click();
  await page.waitForTimeout(800);
  const drawer = page.locator("dialog[open]").last();
  await drawer.locator("[name=note]").fill("ตรวจยอดกับใบเสร็จแล้ว");
  const decide = drawer.getByRole("button", { name: "บันทึกผลพิจารณา" });
  await camera.shot("bkp-corrections-d", [drawer.locator("[name=decision]"), drawer.locator("[name=note]"), decide], 900);
  await decide.click();
  await page.waitForFunction(() => !document.querySelector("dialog[open]"), undefined, { timeout: 30000 });

  await camera.go(`/sales/${id}?tab=money`);
  await main.getByRole("button", { name: "บันทึกจ่ายคืน", exact: true }).click();
  await page.waitForTimeout(800);
  const pay = page.locator("dialog[open]").last();
  await camera.shot("bkp-corrections-e", [pay.locator("button[type=submit]").last()], 1100);
});
