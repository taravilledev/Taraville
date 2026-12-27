// @ts-expect-error Node runs this script directly.
import { Camera } from "./capture.mts";
// @ts-expect-error Node runs this script directly.
import { bkpCase, houseAddress, user } from "./bkp-story.mts";

// BKP manual, "เปิดโครงการ": open from a Lead, the sale data and the house brief. Page: manual/src/content/docs/bkp/open.md
process.env.LEAD_ONLY = "1";
const { leadId } = await bkpCase("open");

await (await Camera.open(user)).run(async camera => {
  const { page } = camera;
  const main = page.locator("main").last();
  const button = (name: string) => page.getByRole("button", { name, exact: true });

  await camera.go(`/leads/${leadId}`);
  const openButton = main.getByRole("button", { name: "เปิดโครงการ", exact: true }).first();
  await camera.shot("bkp-open-a", [openButton]);
  await openButton.click();
  const confirm = page.getByRole("checkbox", { name: "ยืนยันเปิดโครงการสำหรับรายการนี้" });
  await confirm.check();
  await camera.shot("bkp-open-b", [confirm, button("ยืนยันเปิดโครงการ")]);
  await button("ยืนยันเปิดโครงการ").click();
  await page.waitForURL("**/sales/**", { timeout: 30000 });
  const id = new URL(page.url()).pathname.split("/")[2];

  await camera.go(`/sales/${id}?tab=overview`);
  await button("จัดการโครงการ").click();
  const editLink = page.getByRole("dialog", { name: "จัดการโครงการ" }).getByRole("link", { name: "แก้ข้อมูลการขาย" });
  await page.waitForTimeout(500); // the menu fades in
  await camera.shot("bkp-open-c", [button("จัดการโครงการ"), editLink]);
  await camera.go(`/sales/${id}?task=edit-case`);
  await page.locator("[name=address]").fill(houseAddress);
  await camera.shot("bkp-open-d", [page.locator("[name=address]"), button("บันทึกข้อมูลการขาย")], 1700);
  await button("บันทึกข้อมูลการขาย").click();
  await page.waitForURL(url => !url.search.includes("task="), { timeout: 30000 });

  await camera.go(`/sales/${id}?task=design`);
  await button("เพิ่มความต้องการ").click();
  await page.locator("[name=house_model]").selectOption({ label: "BKP-SAMPLE · บ้านตัวอย่าง 120" });
  await page.locator("[name=budget]").fill("1000000");
  await camera.shot("bkp-open-e", [page.locator("[name=house_model]"), button("บันทึกความต้องการบ้าน")], 1300);
  await button("บันทึกความต้องการบ้าน").click();
  await button("แก้ไขความต้องการ").waitFor();
});
