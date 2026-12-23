import assert from "node:assert/strict";
// @ts-expect-error Node runs this check directly.
import { amount, openTask, page, paperShows, png, receive, sale, sql, submit, walk } from "./taraville-ui.mts";

// From the booking summary to the signed sale contract through the real screens.
// Rules and refusals belong in taraville-reservation.check.mts, which needs no browser.
const signButton = "บันทึกสัญญาจะซื้อจะขายที่ลงนามแล้ว";
const status = () => sql(`select status from private.sales_cases where id='${sale}'`);

await walk("Taraville booking to sale contract in the browser", async () => {
  await openTask("booking-summary");
  await page.getByLabel("ยอดจอง (บาท)").fill("10000");
  await page.getByLabel("ยอดวันทำสัญญา (บาท)").fill("90000");
  await page.getByLabel("ยอดดาวน์รวม (บาท)").fill("300000");
  await page.getByLabel("ผ่อนดาวน์กี่งวด").fill("3");
  await page.getByLabel("วิธีชำระ").selectOption("cash");
  await submit("บันทึกสรุปการจอง");
  await paperShows("summary", ["ราคาลูกค้า 1,900,000 บาท", "ทำสัญญาจอง 10,000 บาท", "ทำสัญญา 90,000 บาท", "3 งวด ๆ ละ 100,000 บาท", "คงเหลือชำระวันโอน 1,500,000 บาท"]);
  assert.equal(status(), "draft", "a summary does not hold the plot");
  console.log("ok: the booking summary is saved and printed");

  await openTask("reserve");
  for (const name of [/สำเนาบัตรประชาชน/, /สำเนาทะเบียนบ้าน/, /ตรวจแปลง/]) await page.getByRole("checkbox", { name }).check();
  await submit("ทำสัญญาจอง");
  await paperShows("booking", ["UI1", "1,900,000.00", "10,000.00"]);
  assert.equal(status(), "reserved");
  console.log("ok: the reservation contract is issued and the plot is held");

  await openTask("sign-property-contract");
  assert.equal(await page.getByRole("button", { name: signButton }).count(), 0, "no signing before the booking money");
  await openTask("prepare-payment");
  assert.ok(await page.getByRole("radio", { name: "เงินจอง" }).isChecked());
  assert.equal(await amount.inputValue(), "10000.00", "the booking still owed is filled in");
  assert.equal(await page.getByLabel("รายการในใบเสร็จ").inputValue(), "เงินจองแปลง UI1");
  const tick = page.getByRole("checkbox", { name: /ได้รับเงินจริงแล้ว/ });
  await tick.check();
  await amount.fill("9000");
  assert.ok(!await tick.isChecked(), "changing the paper takes the tick away");
  await page.getByText("ยังค้างอีก 1,000.00 บาท").waitFor();
  await page.getByRole("button", { name: /ใส่ยอดค้าง/ }).click();
  await page.getByRole("radio", { name: "โอน", exact: true }).check();
  await tick.check();
  await page.getByRole("button", { name: "รับเงินและออกใบเสร็จ" }).click();
  await page.getByRole("alert").filter({ hasText: "แนบสลิปโอนเงินก่อน" }).waitFor();
  await page.locator('input[type="file"]').setInputFiles({ name: "slip.png", mimeType: "image/png", buffer: png });
  await page.getByText("✓ แนบแล้ว slip.png").waitFor();
  await receive();
  assert.match(sql(`select proof_path from private.sales_payments where case_id='${sale}'`), /\/payment\/.+\.png$/);
  await paperShows("receipt", ["เงินจองแปลง UI1", "✓โอน", "รวมทั้งสิ้น (บาท) 10,000.00"]);
  console.log("ok: the booking money is received with a receipt, and only then can the contract be signed");

  await openTask("sign-property-contract");
  assert.equal(await page.getByLabel("จำนวนงวดดาวน์ (0 หากไม่มี)").inputValue(), "3");
  await page.locator('input[type="file"]').setInputFiles({ name: "contract.png", mimeType: "image/png", buffer: png });
  await page.getByRole("button", { name: /อัปโหลดหลัก/ }).click();
  await page.getByText("อัปโหลดสำเร็จ · พร้อมบันทึกรายการ").waitFor();
  await page.getByRole("checkbox", { name: /ตรวจสอบสัญญาที่ลงนาม/ }).check();
  await submit(signButton);
  assert.equal(status(), "contracted");
  // Booking 10,000 + contract day 90,000 + three down payments of 100,000 + balance 1,500,000 = the 1,900,000 price.
  assert.equal(sql(`select string_agg(gross_cents::text, ',' order by position) from private.sales_instalments where case_id='${sale}' and is_active`),
    "1000000,9000000,10000000,10000000,10000000,150000000");
  await page.goto(`/sales/${sale}?tab=money`);
  for (const owed of ["ค้าง 90,000.00 บาท", "1,890,000.00 บาท"]) await page.getByText(owed, { exact: true }).first().waitFor();
  console.log("ok: the signed contract opens the payment schedule, contract day next");

  await openTask(`issue-invoice&row=${sql(`select id from private.sales_instalments where case_id='${sale}' and label='วันทำสัญญา' and is_active`)}`);
  const due = page.getByLabel("วันครบกำหนดชำระ"), agreed = page.getByRole("checkbox", { name: /ตรวจงวด ยอดเงิน และวันครบกำหนดแล้ว/ });
  await due.fill("2099-01-31");
  await agreed.check();
  await due.fill("2099-02-28");
  assert.ok(!await agreed.isChecked(), "changing the due date takes the tick away");
  await agreed.check();
  await submit("ยืนยันออกใบแจ้งชำระ");
  await paperShows("invoice", ["วันทำสัญญา", "วันครบกำหนด 28/2/2642", "ยอดต้องชำระ (บาท) 90,000.00"]);
  console.log("ok: the contract-day invoice is issued from its own paper");
});
