import assert from "node:assert/strict";
// @ts-expect-error Node runs this script directly.
import { Camera, signInExecutive, sql } from "./capture.mts";
// @ts-expect-error Node runs this script directly.
import { latestSale, openTask, send } from "./taraville-story.mts";

// Taraville manual, "โอนและส่งมอบ": the transfer-day sum, its invoice, the money, the two dates and closing.
// Page: manual/src/content/docs/taraville/transfer.md. Runs after taraville-down.mts and closes the sample project.
await signInExecutive();
const sale = latestSale("มานี");
assert.equal(sql(`select sum(amount_cents) from private.sales_payments where case_id='${sale}'`), "40000000", "run taraville-down.mts first");
const [unit, development, code] = sql(`select u.id, u.development_id, u.code from private.sales_cases c join private.sales_units u on u.id=c.unit_id where c.id='${sale}'`).split("|");

await (await Camera.open()).run(async camera => {
  const { page } = camera;
  const input = (name: string) => page.getByLabel(name, { exact: true });
  const button = (name: string) => page.getByRole("button", { name, exact: true });

  await openTask(camera, sale, "transfer-amount");
  await input("ค่าโอนกรรมสิทธิ์ (บาท)").fill("20000");
  await input("ค่ามิเตอร์น้ำและไฟฟ้า (บาท)").fill("15000");
  await camera.shot("taraville-transfer-a", [input("ค่าโอนกรรมสิทธิ์ (บาท)"), input("ภาษีส่วนต่าง 4.3% (บาท)"), button("บันทึกยอดวันโอน")], 1700);
  await send(camera, "บันทึกยอดวันโอน");

  await openTask(camera, sale, "issue-transfer-invoice");
  await input("วันครบกำหนดชำระ").fill(new Date(Date.now() + 7 * 864e5).toLocaleDateString("en-CA"));
  await page.getByRole("checkbox").check(); // after the date: any change removes the tick
  await camera.shot("taraville-transfer-b", [input("วันครบกำหนดชำระ"), page.getByRole("checkbox").locator("xpath=.."), button("ยืนยันออกใบแจ้งชำระ")], 1500);
  await send(camera, "ยืนยันออกใบแจ้งชำระ");

  await openTask(camera, sale, "receive-transfer-day");
  await page.getByRole("checkbox", { name: /ได้รับเงินจริงแล้ว/ }).check();
  await camera.shot("taraville-transfer-c", [page.getByRole("checkbox", { name: /ได้รับเงินจริงแล้ว/ }).locator("xpath=.."), button("รับเงินและออกใบเสร็จ")], 1500);
  await send(camera, "รับเงินและออกใบเสร็จ");

  // The finished-house mark that setup.md explains: the two dates cannot be recorded without it.
  await camera.go(`/sales/settings/catalog?project=${development}`);
  await page.getByRole("row").filter({ hasText: code }).getByRole("button", { name: "แก้ไข" }).click();
  const drawer = page.getByRole("dialog");
  await drawer.getByText("บ้านสร้างเสร็จแล้ว (บันทึกวันโอนได้)").click();
  await drawer.getByRole("button", { name: "บันทึกบ้าน/แปลง" }).click();
  await drawer.waitFor({ state: "hidden" });
  assert.equal(sql(`select is_finished from private.sales_units where id='${unit}'`), "t");

  await openTask(camera, sale, "record-handover");
  const today = new Date().toLocaleDateString("en-CA");
  await input("วันโอนกรรมสิทธิ์ที่สำนักงานที่ดิน").fill(today);
  await input("วันส่งมอบบ้านให้ลูกค้า").fill(today);
  await camera.shot("taraville-transfer-d", [input("วันโอนกรรมสิทธิ์ที่สำนักงานที่ดิน"), input("วันส่งมอบบ้านให้ลูกค้า"), button("บันทึกวันโอนและส่งมอบ")], 1000);
  await send(camera, "บันทึกวันโอนและส่งมอบ");

  await openTask(camera, sale, "complete-case");
  await page.getByRole("checkbox", { name: /ยืนยันปิดโครงการ/ }).check();
  await camera.shot("taraville-transfer-e", [page.getByRole("checkbox", { name: /ยืนยันปิดโครงการ/ }).locator("xpath=.."), button("ยืนยันปิดโครงการ")], 900);
  await send(camera, "ยืนยันปิดโครงการ");
});
console.log(sql(`select status from private.sales_cases where id='${sale}'`));
