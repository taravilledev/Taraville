import type { Locator } from "playwright-core";
// @ts-expect-error Node runs this script directly.
import { assertEmpty, Camera, signInExecutive } from "./capture.mts";

// Stock manual, "ค่าใช้จ่าย": reading the list, recording an expense, marking it as paid. Page: manual/src/content/docs/stock/costs.md
// Runs after stock-sites.mts and stock-bills.mts: the list shows their slip and bill next to the expense recorded here.
assertEmpty("private.project_payments");
await signInExecutive();

await (await Camera.open()).run(async camera => {
  const { page } = camera;
  const button = (name: string | RegExp) => page.getByRole("button", { name, exact: true });
  const main = page.locator("main");

  await camera.go("/costs");
  await camera.shot("stock-24-a", [camera.menu("ค่าใช้จ่าย"), page.getByRole("navigation", { name: "กลุ่มค่าใช้จ่าย" }), page.getByRole("search")
    .and(page.locator("form")).first().locator("xpath=.."), [main.getByRole("link", { name: "พิมพ์ / PDF" }), main.getByRole("link", { name: "ส่งออก CSV" })]]);
  await main.getByRole("link", { name: "สรุปแยกไซต์" }).click();
  await page.waitForURL("**/costs/projects");
  await camera.shot("stock-24-b", [main.getByRole("link", { name: "สรุปแยกไซต์" })]);

  await camera.go("/costs");
  await button("บันทึกค่าใช้จ่าย").click();
  const dialog = page.getByRole("dialog");
  const input = (name: string) => dialog.locator(`[id$="-${name}"]`); // a label around a list also holds its choices
  const part = (title: string, ...inside: Locator[]) => [dialog.getByRole("heading", { name: title, exact: true }), ...inside];
  await camera.choose(input("projectId"), "ไซต์ตัวอย่าง");
  await camera.choose(input("plotId"), "แปลง 1");
  await dialog.getByText("ค่าวัสดุ", { exact: true }).click();
  await camera.shot("stock-25-c", [dialog.getByRole("radiogroup", { name: "บันทึกแบบไหน" })]);

  await dialog.getByText("ค่าแรง", { exact: true }).click();
  await input("categoryId").click();
  await page.getByPlaceholder("ค้นหาชื่อหรือรหัส").fill("ค่าแรง");
  await page.getByRole("option", { name: "ค่าแรง" }).first().click();
  await dialog.getByLabel("จ่าย", { exact: true }).fill("ช่าง ตัวอย่าง");
  await dialog.getByLabel("รายละเอียด").fill("ค่าแรงงวดที่ 1");
  await dialog.getByText("รอจ่าย", { exact: true }).click();
  await camera.shot("stock-25-a", [part("ไซต์", input("plotId")), part("จ่ายค่าอะไร", input("categoryId")),
    part("จ่ายให้ใคร เมื่อไหร่", input("detail"), input("claimedOn")), part("เอกสาร", input("taxBillCompany"), dialog.getByText("เลือกไฟล์", { exact: true }))]);

  await dialog.getByLabel("ยอดเงินก่อน VAT").fill("10000");
  await dialog.getByText("หักภาษี ณ ที่จ่าย", { exact: true }).click();
  await button("คิด 3%").click();
  await camera.shot("stock-25-b", [part("ยอดเงิน", button("คิด 3%"), input("withheld")), [button("บันทึกแล้วคีย์ต่อ"), dialog.getByRole("button", { name: "บันทึกค่าใช้จ่าย" })]]);
  await dialog.getByRole("button", { name: "บันทึกค่าใช้จ่าย" }).click();
  await dialog.waitFor({ state: "hidden" });

  await camera.go("/costs");
  await camera.shot("stock-26-a", [main.getByRole("link", { name: "ดูเฉพาะรอจ่าย" }), main.getByRole("row", { name: /ช่าง ตัวอย่าง/ })]);
  await main.getByRole("row", { name: /ช่าง ตัวอย่าง/ }).getByRole("link").first().click();
  await page.waitForURL("**/costs/payments/**");
  await page.waitForLoadState("networkidle");
  await camera.shot("stock-26-b", [page.getByRole("dialog").locator("form").filter({ has: button("บันทึกว่าจ่ายแล้ว") })]);
});
