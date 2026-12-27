import assert from "node:assert/strict";
// @ts-expect-error Node runs this check directly.
import { amount, changeWord, everyWordAnswers, openTask, page, panel, paperShows, png, receive, sale, sql, submit, walk } from "./taraville-ui.mts";

// From the booking summary to the signed sale contract through the real screens.
// Rules and refusals belong in taraville-reservation.check.mts, which needs no browser.
const printButton = page.getByRole("button", { name: "บันทึกและพิมพ์ทั้งชุด" }), signButton = page.getByRole("button", { name: "บันทึกสัญญาที่ลงนามแล้ว" });
const prints = () => page.evaluate(() => Number(document.body.dataset.prints ?? 0));
await page.addInitScript(() => { window.print = () => { document.body.dataset.prints = String(Number(document.body.dataset.prints ?? 0) + 1); }; });
const status = () => sql(`select status from private.sales_cases where id='${sale}'`);

await walk("Taraville booking to sale contract in the browser", async () => {
  // The booking summary is typed on its own paper; what it cannot save yet, the button says and leads to.
  await openTask("booking-summary");
  await everyWordAnswers();
  const save = page.getByRole("button", { name: "บันทึกสรุปการจอง" }), left = page.locator("aside").getByText(/^คงเหลือวันโอน/);
  await page.getByLabel("วิธีชำระ").selectOption("cash");
  await save.click({ force: true });
  assert.equal(await page.getByLabel("ยอดจอง (บาท)").evaluate(node => node === document.activeElement), true, "the button leads to the missing booking amount");
  await page.keyboard.type("10,000");
  await page.getByLabel("ยอดวันทำสัญญา (บาท)").fill("90000");
  await page.getByLabel("ยอดดาวน์รวม (บาท)").fill("2000000");
  await page.getByLabel("ผ่อนดาวน์กี่งวด").fill("3");
  await page.getByText("ยอดที่เก็บก่อนโอนมากกว่าราคาบ้าน").waitFor();
  await page.getByLabel("ยอดดาวน์รวม (บาท)").fill("300000");
  assert.equal(await left.innerText(), "คงเหลือวันโอน 1,500,000.00 บาท", "the balance follows the typing");
  await changeWord("customer.phone", "เบอร์โทรศัพท์", "0811111111", "บันทึกข้อมูลการขาย");
  await changeWord("customer.address", "บ้านเลขที่", "99/7", "บันทึกข้อมูลการขาย"); // typed once: the parts for the contracts, the line for the other papers
  assert.equal(await page.getByLabel("ยอดดาวน์รวม (บาท)").inputValue(), "300000", "a save in the panel keeps what was typed on the paper");
  await submit("บันทึกสรุปการจอง");
  await paperShows("summary", ["0811111111", "ที่อยู่ 99/7", "ราคาลูกค้า 1,900,000 บาท", "ทำสัญญาจอง 10,000 บาท", "ทำสัญญา 90,000 บาท", "3 งวด ๆ ละ 100,000 บาท", "คงเหลือชำระวันโอน 1,500,000 บาท"]);
  assert.equal(status(), "draft", "a summary does not hold the plot");
  console.log("ok: the booking summary is saved and printed");

  // The reservation contract is read before it exists. A new price needs a new summary, redone without leaving the page.
  await openTask("reserve");
  await everyWordAnswers();
  const boxes = [/สำเนาบัตรประชาชน/, /สำเนาทะเบียนบ้าน/, /ตรวจแปลง/].map(name => page.getByRole("checkbox", { name })), reserve = page.getByRole("button", { name: "ทำสัญญาจอง", exact: true });
  for (const box of boxes) await box.check();
  await changeWord("sale.list_price", "ราคาขาย (บาท)", "1910000", "บันทึกข้อมูลการขาย");
  assert.deepEqual([await boxes[0].isChecked(), await boxes[2].isChecked()], [true, false], "a change takes the last tick away, not the papers in hand");
  await page.getByText("ต้องทำสรุปการจองใหม่ก่อนทำสัญญาจอง").first().waitFor();
  await reserve.click({ force: true });
  await panel.getByLabel("ยอดจอง (บาท)").waitFor(); // the button opens the summary that has to be redone
  await page.keyboard.press("Escape");
  await panel.waitFor({ state: "detached" });
  await changeWord("sale.list_price", "ราคาขาย (บาท)", "1900000", "บันทึกข้อมูลการขาย");
  await changeWord("plot.house_no", "บ้านเลขที่", "88/1", "บันทึกบ้าน/แปลง");
  await boxes[2].check();
  assert.equal(await page.locator("main").getByText("ต้องทำสรุปการจองใหม่ก่อนทำสัญญาจอง").count(), 0, "the old price again needs no new summary");
  const draft = await page.locator("article").innerText();
  await submit("ทำสัญญาจอง");
  await paperShows("booking", ["UI1", "อยู่บ้านเลขที่ 99/7", "88/1", "1,900,000.00", "10,000.00"]);
  const plain = (text: string) => text.replace(/\s+/g, "").replace(/เลขที่(ยังไม่ออกเลข|TRV-B[\d-]+)/, "").replace(/ข้อมูลที่ยังไม่มีในระบบ.*?(?=สัญญา)/, "");
  assert.equal(plain(await page.locator("article").innerText()), plain(draft), "the contract is issued as it was read");
  assert.equal(status(), "reserved");
  console.log("ok: the reservation contract is issued and the plot is held");

  await openTask("sign-property-contract");
  await page.getByText("ต้องรับเงินจองให้ครบก่อนพิมพ์").first().waitFor();
  await printButton.click({ force: true }); // it is marked disabled, and still says why
  assert.equal(await prints(), 0, "nothing prints before the booking money");
  await openTask("prepare-payment");
  assert.ok(await page.getByRole("radio", { name: "เงินจอง" }).isChecked());
  assert.equal(await amount.inputValue(), "10000.00", "the booking still owed is filled in");
  assert.equal(await page.getByLabel("รายการในใบเสร็จ").inputValue(), "เงินจองแปลง UI1(88/1)");
  const tick = page.getByRole("checkbox", { name: /ได้รับเงินจริงแล้ว/ });
  await tick.check();
  await amount.fill("9000");
  assert.ok(!await tick.isChecked(), "changing the paper takes the tick away");
  await page.getByText("ยังค้างอีก 1,000.00 บาท").waitFor();
  await page.getByRole("button", { name: /ใส่ยอดค้าง/ }).click();
  await page.getByRole("radio", { name: "โอน", exact: true }).check();
  await tick.check();
  await page.getByRole("button", { name: "รับเงินและออกใบเสร็จ" }).click({ force: true });
  await page.getByText("แนบสลิปโอนเงินก่อน").waitFor();
  assert.equal(await page.locator('input[type="file"]').evaluate(node => node === document.activeElement), true, "the button leads to the slip");
  await page.locator('input[type="file"]').setInputFiles({ name: "slip.png", mimeType: "image/png", buffer: png });
  await page.getByText("✓ แนบแล้ว slip.png").waitFor();
  await receive();
  assert.match(sql(`select proof_path from private.sales_payments where case_id='${sale}'`), /\/payment\/.+\.png$/);
  await paperShows("receipt", ["ที่อยู่ 99/7", "เงินจองแปลง UI1(88/1)", "✓โอน", "รวมทั้งสิ้น (บาท) 10,000.00"]);
  console.log("ok: the booking money is received with a receipt, and only then can the contract be signed");

  await openTask("sign-property-contract");
  await everyWordAnswers();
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
  // ADR 0101: an executive edits a clause after the print, in another window. The signed copy is compared and stored as printed.
  const editor = await page.context().newPage();
  await editor.goto("/sales/settings/issuers/contract?brand=TARAVILLE", { waitUntil: "networkidle" });
  await editor.locator("textarea").first().fill("CLAUSE EDITED AFTER PRINT");
  await editor.getByRole("button", { name: "บันทึกข้อความสัญญา" }).click();
  await editor.waitForURL(url => !url.pathname.endsWith("/contract"));
  await editor.close();
  await openTask("sign-property-contract");
  await page.getByText("ข้อความสัญญาเปลี่ยนหลังพิมพ์ฉบับนี้").waitFor();
  assert.match(await page.locator("article[data-form]").allInnerTexts().then(texts => texts.join("")), /SYNTHETIC DEV PROPERTY CONTRACT/, "the page shows what was printed");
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
  await paperShows("contract", ["SYNTHETIC DEV PROPERTY CONTRACT", "1-2345-67890-12-3", "SYN-1", "ติดต่อกัน 3 งวด", "บันทึกข้อตกลงแนบท้ายสัญญาจะซื้อจะขาย", "Synthetic one Synthetic two"]);
  await page.goto(`/sales/${sale}?tab=money`);
  await page.getByRole("row", { name: /วันทำสัญญา/ }).getByRole("cell", { name: "90,000.00", exact: true }).waitFor();
  await page.getByText("1,800,000.00", { exact: true }).first().waitFor(); // the later stages, in the money card beside the work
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
