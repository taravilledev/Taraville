// @ts-expect-error Node runs this script directly.
import { assertEmpty, Camera, signInExecutive } from "./capture.mts";

// Stock manual, "ยอดยกมา": the cut-over date, the count, confirming it, starting over. Page: manual/src/content/docs/stock/opening.md
// Runs after stock-catalog.mts, whose products it counts, and before stock-issue.mts, which issues what is counted here.
const count = [["ปูนซีเมนต์ ตัวอย่าง 50 กก.", "40", "6000.00"], ["เหล็กเส้น ตัวอย่าง 12 มม.", "100", "20000.00"]];
assertEmpty("private.stock_openings", "private.stock_bills");
await signInExecutive();

await (await Camera.open()).run(async camera => {
  const { page } = camera;
  const button = (name: string | RegExp) => page.getByRole("button", { name, exact: true });
  const tab = (name: string) => page.getByRole("navigation", { name: "หมวดตั้งค่า" }).getByRole("link", { name, exact: true });
  const field = (id: string) => [page.locator(`label[for=${id}]`), page.locator(`#${id}`)];

  await camera.go("/stock/settings");
  await page.locator("#cutover-date").fill("2026-12-01");
  const saveDate = page.locator("form", { has: page.locator("#cutover-date") }).getByRole("button", { name: "บันทึก" });
  await camera.shot("stock-09-a", [camera.menu("ตั้งค่า"), tab("สต็อก"), field("cutover-date"), saveDate]);
  await Promise.all([page.waitForResponse(response => response.request().method() === "POST"), saveDate.click()]);

  // For the page "เบิกสินค้า": the warehouse is only empty until the count below is confirmed.
  await camera.go("/stock/issue");
  await camera.shot("stock-22-a", [[page.getByRole("heading", { name: "เบิกสินค้า" }), page.getByText("ยังเบิกสินค้าไม่ได้")]]);

  await camera.go("/stock/opening");
  await camera.shot("stock-10-a", [camera.menu("ตั้งค่า"), tab("ยอดยกมา"), button("เริ่มนับยอดยกมา")]);
  await button("เริ่มนับยอดยกมา").click();
  const add = button(/เพิ่มรายการ$/), saveDraft = button("บันทึกร่าง");
  for (const [product, quantity, cost] of count) {
    await page.locator("#opening-add").selectOption({ label: product });
    if (product === count[1][0]) await camera.shot("stock-10-b", [[...field("opening-add"), add], page.getByRole("table"), saveDraft]);
    await add.click();
    await page.getByLabel(`จำนวน ${product}`).fill(quantity);
    await page.getByLabel(`มูลค่าก่อน VAT ${product}`).fill(cost);
  }
  await saveDraft.click();

  await page.locator("summary", { hasText: "ยืนยันยอดยกมา" }).click();
  await page.getByRole("checkbox").check();
  await camera.shot("stock-11-a", [page.getByText("ยืนยันว่ายอดยกมานี้ถูกต้อง"), button("ยืนยันยอดยกมา")], 900);
  await button("ยืนยันยอดยกมา").click();
  await camera.shot("stock-13-a", [[button("นับใหม่แทนชุดนี้"), button("ยกเลิกรายการนี้")]]);

  await camera.go("/stock/settings");
  await camera.shot("stock-12-a", [[...field("cutover-locked"), page.getByText("ล็อกแล้ว")]]);
});
