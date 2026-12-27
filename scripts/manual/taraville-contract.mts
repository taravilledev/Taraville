import assert from "node:assert/strict";
// @ts-expect-error Node runs this script directly.
import { Camera, samplePhoto, signInExecutive, sql } from "./capture.mts";
// @ts-expect-error Node runs this script directly.
import { latestSale, openTask, send, stubPrint } from "./taraville-story.mts";

// Taraville manual, "สัญญาจะซื้อจะขาย": fill on the paper, print, attach the signed copy, receive the contract-day money.
// Page: manual/src/content/docs/taraville/contract.md. Runs after taraville-booking.mts.
await signInExecutive();
const sale = latestSale("มานี");
assert.equal(sql(`select status from private.sales_cases where id='${sale}'`), "reserved", "run taraville-booking.mts first");
const signed = await samplePhoto("สัญญาตัวอย่างที่ลงนามแล้ว");

await (await Camera.open()).run(async camera => {
  const { page } = camera;
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const input = (name: string) => page.getByLabel(name, { exact: true });
  await stubPrint(camera);

  await openTask(camera, sale, "sign-property-contract");
  await camera.shot("taraville-contract-a", [page.locator("aside").getByText(/^ยังว่าง/), input("เลขบัตรประชาชน"), button("บันทึกและพิมพ์ทั้งชุด")], 1700);
  await input("เลขบัตรประชาชน").fill("0000000000000");
  await input("เลขโฉนด ระวาง เลขที่ดิน หน้าสำรวจ").fill("0000");
  await input("ผิดนัดติดต่อกันกี่งวด").fill("3");
  await button("บันทึกและพิมพ์ทั้งชุด").click();
  const tick = page.getByRole("checkbox", { name: /ลงนามครบทุกฉบับ/ });
  await tick.waitFor();
  await page.locator('input[type="file"]').setInputFiles({ name: "contract.png", mimeType: "image/png", buffer: signed });
  await page.getByText("✓ แนบแล้ว contract.png").waitFor();
  await tick.check();
  await camera.shot("taraville-contract-b", [button("พิมพ์ทั้งชุด"), page.getByText("✓ แนบแล้ว contract.png"), tick.locator("xpath=.."), button("บันทึกสัญญาที่ลงนามแล้ว")], 1700);
  await send(camera, "บันทึกสัญญาที่ลงนามแล้ว");

  await camera.go(`/sales/${sale}?tab=sale-contract`);
  const main = page.locator("main");
  await camera.shot("taraville-contract-c", [main.getByRole("link", { name: "เปิดสัญญาจะซื้อจะขาย" }), main.getByRole("link", { name: "รับเงิน", exact: true }).first()], 1100);
  await main.getByRole("link", { name: "รับเงิน", exact: true }).first().click();
  await page.waitForURL(/task=prepare-instalment/);
  await page.waitForLoadState("networkidle");
  await page.getByRole("checkbox", { name: /ได้รับเงินจริงแล้ว/ }).check();
  await send(camera, "รับเงินและออกใบเสร็จ");
});
console.log(sql(`select status from private.sales_cases where id='${sale}'`));
