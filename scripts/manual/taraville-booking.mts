import assert from "node:assert/strict";
// @ts-expect-error Node runs this script directly.
import { Camera, signInExecutive, sql } from "./capture.mts";
// @ts-expect-error Node runs this script directly.
import { latestSale, openTask, send } from "./taraville-story.mts";

// Taraville manual, "จอง": the booking summary, the reservation contract, the booking money. Page: manual/src/content/docs/taraville/booking.md
// Runs after taraville-open.mts and leaves the sale reserved with the booking paid, for taraville-contract.mts.
await signInExecutive();
const sale = latestSale("มานี");
assert.equal(sql(`select status from private.sales_cases where id='${sale}'`), "draft", "run taraville-open.mts again first");
const day = (days: number) => new Date(Date.now() + days * 86_400_000).toLocaleDateString("en-CA", { timeZone: "Asia/Bangkok" });

await (await Camera.open()).run(async camera => {
  const { page } = camera;
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const input = (name: string) => page.getByLabel(name, { exact: true });

  await openTask(camera, sale, "booking-summary");
  await input("วิธีชำระ").selectOption("loan");
  await input("ยอดยื่นกู้ (บาท)").fill("2100000");
  await input("ยอดจอง (บาท)").fill("10000");
  await input("ยอดวันทำสัญญา (บาท)").fill("90000");
  await input("ยอดดาวน์รวม (บาท)").fill("300000");
  await input("ผ่อนดาวน์กี่งวด").fill("3");
  await input("วันนัดจอง").fill(day(0));
  await input("วันนัดทำสัญญา").fill(day(0));
  await input("วันนัดดาวน์งวดแรก").fill(day(30));
  await camera.shot("taraville-booking-a", [input("ยอดจอง (บาท)"), button("บันทึกสรุปการจอง")], 1500);
  await send(camera, "บันทึกสรุปการจอง");

  await openTask(camera, sale, "reserve");
  const ticks = ["ได้รับสำเนาบัตรประชาชนแล้ว", "ได้รับสำเนาทะเบียนบ้านแล้ว", "ตรวจแปลง ราคา และยอดจองแล้ว"].map(name => page.getByRole("checkbox", { name }));
  for (const tick of ticks) await tick.check();
  await camera.shot("taraville-booking-b", [ticks.map(tick => tick.locator("xpath=..")), button("ทำสัญญาจอง")], 1100);
  await send(camera, "ทำสัญญาจอง");

  await camera.go(`/sales/${sale}?tab=booking`);
  const main = page.locator("main");
  await camera.shot("taraville-booking-c", [main.getByRole("link", { name: "รับเงิน", exact: true }).first(), main.getByRole("link", { name: "ออกใบแจ้งชำระ", exact: true }).first()], 1000);

  await openTask(camera, sale, "prepare-payment");
  const received = page.getByRole("checkbox", { name: /ได้รับเงินจริงแล้ว/ });
  await received.check();
  await camera.shot("taraville-booking-d", [input("จำนวนเงินรับ (บาท)"), received.locator("xpath=.."), button("รับเงินและออกใบเสร็จ")], 1300);
  await send(camera, "รับเงินและออกใบเสร็จ");
});
console.log(sql(`select status from private.sales_cases where id='${sale}'`));
