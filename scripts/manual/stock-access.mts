// @ts-expect-error Node runs this script directly.
import { addStaff, Camera, signInExecutive } from "./capture.mts";

// Stock manual, "ภาพรวม" and "สิทธิ์งานสต็อก": the menu, and what each person may do. Pages: manual/src/content/docs/stock/{index,access}.md
await signInExecutive();
await addStaff("พนักงานสต็อก (ตัวอย่าง)");

await (await Camera.open()).run(async camera => {
  const { page } = camera;
  const main = page.locator("main");

  await camera.go("/stock/on-hand");
  await camera.shot("stock-01-a", [[camera.menu("ไซต์ก่อสร้าง"), camera.menu("สินค้าและผู้ขาย")]]);

  await camera.go("/sales/settings/permissions");
  await camera.shot("stock-07-a", [camera.menu("ตั้งค่า"), main.getByRole("link", { name: "สิทธิ์พนักงาน" }), main.getByRole("link", { name: "พนักงานสต็อก (ตัวอย่าง)" })]);
  await main.getByRole("link", { name: "พนักงานสต็อก (ตัวอย่าง)" }).click();
  await page.waitForURL(/staff=/);
  await page.waitForLoadState("networkidle");
  await page.getByRole("checkbox", { name: "ดูต้นทุนและยอดเงินในบิลซื้อ" }).click();
  await camera.shot("stock-07-b", [main.locator("section", { has: page.getByRole("heading", { name: "งานสต็อก", exact: true }) }), page.getByRole("button", { name: "ตรวจและบันทึก" })], 1100);
});
