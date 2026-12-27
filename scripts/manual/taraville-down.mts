import assert from "node:assert/strict";
// @ts-expect-error Node runs this script directly.
import { Camera, signInExecutive, sql } from "./capture.mts";
// @ts-expect-error Node runs this script directly.
import { latestSale, openTask, send } from "./taraville-story.mts";

// Taraville manual, "ผ่อนดาวน์": the plan, receiving, moving the unpaid ones into the transfer day and back. Page: manual/src/content/docs/taraville/down.md
// Runs after taraville-contract.mts and leaves every down payment received, for taraville-transfer.mts.
await signInExecutive();
const sale = latestSale("มานี");
assert.equal(sql(`select count(*) from private.sales_payments where case_id='${sale}'`), "2", "run taraville-contract.mts first");

await (await Camera.open()).run(async camera => {
  const { page } = camera;
  const main = page.locator("main");
  const link = (name: string) => main.getByRole("link", { name, exact: true });
  const received = page.getByRole("checkbox", { name: /ได้รับเงินจริงแล้ว/ });
  const receive = async () => {
    await received.check();
    await send(camera, "รับเงินและออกใบเสร็จ");
  };

  await camera.go(`/sales/${sale}?tab=down`);
  await camera.shot("taraville-down-a", [link("รับเงินดาวน์").first(), link("เพิ่มงวดดาวน์"), link("ลูกค้าพร้อมโอน")], 1500);

  await openTask(camera, sale, "receive-down-payment");
  // More than one instalment's worth: the paper says which instalments it covers.
  await page.getByLabel("จำนวนเงินรับ (บาท)", { exact: true }).fill("150000");
  await received.check();
  await camera.shot("taraville-down-b", [page.getByRole("button", { name: /ให้ครบ/ }), page.getByLabel("จำนวนเงินรับ (บาท)", { exact: true }), page.getByRole("button", { name: "รับเงินและออกใบเสร็จ" })], 1300);
  await page.getByRole("button", { name: /ให้ครบ/ }).click();
  await receive(); // the tick goes when the amount changes

  await openTask(camera, sale, "merge-down-payments");
  await camera.shot("taraville-down-c", [page.getByRole("button", { name: "รวมเข้ายอดวันโอน" })], 900);
  await send(camera, "รวมเข้ายอดวันโอน");
  await camera.go(`/sales/${sale}?tab=down`);
  await camera.shot("taraville-down-d", [link("กลับไปผ่อนดาวน์ต่อ")], 1100);

  await openTask(camera, sale, "restore-down-payments");
  await send(camera, "กลับไปผ่อนดาวน์ต่อ");
  await openTask(camera, sale, "receive-down-payment");
  await page.getByLabel("จำนวนเงินรับ (บาท)", { exact: true }).fill("200000");
  await receive();
});
console.log(sql(`select count(*), sum(amount_cents) from private.sales_payments where case_id='${sale}'`));
