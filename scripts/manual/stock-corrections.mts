import assert from "node:assert/strict";
// @ts-expect-error Node runs this script directly.
import { Camera, signInExecutive, sql } from "./capture.mts";

// Stock manual, "แก้รายการที่ยืนยันแล้ว": cancelling a slip and a bill. Page: manual/src/content/docs/stock/corrections.md
// Runs last of the pages that show stock and costs: it cancels the slip of stock-issue.mts, and that one took goods of the bill "ตัวอย่าง-001".
const [billId, slipId] = ["private.stock_bills where supplier_bill_no = 'ตัวอย่าง-001'", "private.stock_slips where source = 'issue'"].map(from => sql(`select id from ${from} and reversed_at is null`));
assert.ok(billId && slipId, "Run stock-issue.mts first");
await signInExecutive();

await (await Camera.open()).run(async camera => {
  const { page } = camera;
  const button = (name: string | RegExp) => page.getByRole("button", { name, exact: true });
  const link = (name: string) => page.locator("main").getByRole("link", { name, exact: true });

  await camera.go(`/stock/bills/${billId}`);
  await camera.shot("stock-23-a", [button("ยกเลิกรายการนี้")]);
  await button("ยกเลิกรายการนี้").click();
  await page.getByLabel("เหตุผล *").fill("คีย์จำนวนผิด");
  await camera.shot("stock-23-b", [page.getByText("ยกเลิกรายการนี้?").locator("xpath=../following-sibling::ul[1]"), page.getByLabel("เหตุผล *"), button("ยืนยันยกเลิก")]);
  await button("ยืนยันยกเลิก").click();
  await camera.shot("stock-23-c", [link("ไปที่ใบเบิก")]);

  await link("ไปที่ใบเบิก").click();
  await page.waitForURL("**/stock/slips/**");
  await page.waitForLoadState("networkidle");
  await button("ยกเลิกรายการนี้").click();
  await page.getByLabel("เหตุผล *").fill("บิลคีย์จำนวนผิด");
  await button("ยืนยันยกเลิก").click();
  await camera.shot("stock-23-d", [link("กลับไปยกเลิกบิล")]);
});
