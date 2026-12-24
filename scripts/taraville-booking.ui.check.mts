import assert from "node:assert/strict";
// @ts-expect-error Node runs this check directly.
import { amount, openTask, page, paperShows, png, receive, sale, sql, submit, walk } from "./taraville-ui.mts";

// From the booking summary to the signed sale contract through the real screens.
// Rules and refusals belong in taraville-reservation.check.mts, which needs no browser.
const printButton = page.getByRole("button", { name: "บันทึกและพิมพ์ทั้งชุด" }), signButton = page.getByRole("button", { name: "บันทึกสัญญาที่ลงนามแล้ว" });
const panel = page.getByRole("dialog"), prints = () => page.evaluate(() => Number(document.body.dataset.prints ?? 0));
await page.addInitScript(() => { window.print = () => { document.body.dataset.prints = String(Number(document.body.dataset.prints ?? 0) + 1); }; });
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
  await page.getByText("ต้องรับเงินจองให้ครบก่อนพิมพ์").first().waitFor();
  await printButton.click({ force: true }); // it is marked disabled, and still says why
  assert.equal(await prints(), 0, "nothing prints before the booking money");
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
  // No dead place on the paper: every word is typed, opens the form that keeps it, or says why it cannot change (ADR 0096).
  const words = page.locator("article[data-form] [data-go]"), count = await words.count();
  assert.ok(count, "the paper has words to press");
  const closed = await page.locator("dialog, [data-slot=popover-content]").count();
  for (let index = 0; index < count; index++) {
    await words.nth(index).press("Enter");
    await page.waitForFunction(() => document.querySelector("dialog[open], [data-slot=popover-content]") || document.activeElement?.matches("article input"));
    await page.keyboard.press("Escape");
    await page.waitForFunction(rest => document.querySelectorAll("dialog, [data-slot=popover-content]").length === rest && document.activeElement?.closest("article"), closed); // gone, and back on the paper
  }
  assert.equal(await page.locator("article[data-form] :is([class*=blank], [class*=value])").evaluateAll(nodes => nodes.filter(node => !node.closest("[data-go]")).length), 0, "no word or blank without an answer");
  await page.getByRole("button", { name: "เลขบัตรประชาชน", exact: true }).click(); // from the list of blank places
  await page.keyboard.type("1234567890123");
  assert.equal(await page.getByLabel("เลขบัตรประชาชน").inputValue(), "1-2345-67890-12-3", "the chip leads to the place to type");
  await page.getByLabel("เลขโฉนด ระวาง เลขที่ดิน หน้าสำรวจ").fill("SYN-1");
  await page.getByRole("button", { name: "ผิดนัดติดต่อกันกี่งวด", exact: true }).click(); // clause 5 leaves the count to each contract
  await page.keyboard.type("0");
  await page.getByText("จำนวนงวดที่ผิดนัดต้องเป็นตัวเลข 1 ถึง 99").first().waitFor();
  await page.getByLabel("ผิดนัดติดต่อกันกี่งวด").fill("3");
  // The amounts are kept in the booking summary: its form opens over the contract, filled in, at the clicked amount.
  await page.locator('[data-go="summary.down"]').first().click();
  assert.equal(await panel.getByLabel("ยอดดาวน์รวม (บาท)").evaluate(node => node === document.activeElement), true, "the clicked value is ready to edit");
  assert.equal(await panel.getByLabel("ผ่อนดาวน์กี่งวด").inputValue(), "3", "the last summary is filled in");
  await panel.getByLabel("ยอดดาวน์รวม (บาท)").fill("600000");
  await panel.getByLabel("เงื่อนไขข้อ 1", { exact: true }).fill("Synthetic one");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Synthetic two");
  await page.keyboard.press("Escape");
  await panel.getByText("ยังไม่ได้บันทึกค่าที่แก้").waitFor();
  await panel.getByRole("button", { name: "บันทึกสรุปการจอง" }).click();
  await panel.waitFor({ state: "detached" });
  await page.locator("[data-hit]").first().waitFor();
  assert.equal(await page.getByLabel("เลขบัตรประชาชน").inputValue(), "1-2345-67890-12-3", "a save in the panel keeps what was typed on the paper");
  await printButton.click({ force: true }); // it is marked disabled, and still says why
  assert.equal(await prints(), 0, "the reservation contract no longer matches");
  await page.getByRole("button", { name: "ทำสัญญาจองใหม่" }).click();
  for (const name of [/สำเนาบัตรประชาชน/, /สำเนาทะเบียนบ้าน/, /ตรวจแปลง/]) await panel.getByRole("checkbox", { name }).check();
  await panel.getByRole("button", { name: "ทำสัญญาจอง", exact: true }).click();
  await panel.waitFor({ state: "detached" });
  console.log("ok: a value kept elsewhere is changed and the reservation redone without leaving the contract");

  await page.getByText("พร้อมพิมพ์ให้ลงนาม").waitFor();
  await printButton.click();
  await page.waitForFunction(() => document.body.dataset.prints === "1");
  assert.equal(sql(`select customer_snapshot->>'id_card_no' from private.sales_cases where id='${sale}'`), "1234567890123");
  assert.equal(sql(`select details->>'deed_no' from private.sales_units where id=(select unit_id from private.sales_cases where id='${sale}')`), "SYN-1", "the deed is kept with the plot");
  await signButton.click({ force: true });
  await page.getByText("แนบสัญญาที่ลงนามแล้วก่อนบันทึก").waitFor();
  await page.locator('input[type="file"]').setInputFiles({ name: "contract.png", mimeType: "image/png", buffer: png });
  await page.getByText("✓ แนบแล้ว contract.png").waitFor();
  await page.getByRole("checkbox", { name: /ลงนามครบทุกฉบับ/ }).check();
  await submit("บันทึกสัญญาที่ลงนามแล้ว");
  assert.equal(status(), "contracted");
  // Booking 10,000 + contract day 90,000 + three down payments of 200,000 + balance 1,200,000 = the 1,900,000 price.
  assert.equal(sql(`select string_agg(gross_cents::text, ',' order by position) from private.sales_instalments where case_id='${sale}' and is_active`),
    "1000000,9000000,20000000,20000000,20000000,120000000");
  await paperShows("contract", ["1-2345-67890-12-3", "SYN-1", "ติดต่อกัน 3 งวด", "บันทึกข้อตกลงแนบท้ายสัญญาจะซื้อจะขาย", "Synthetic one Synthetic two"]);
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
