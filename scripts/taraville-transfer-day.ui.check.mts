import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
// @ts-expect-error Node runs this check directly.
import { printedPaper } from "./taraville-contract-paper.mts";
// @ts-expect-error Node runs this check directly.
import { amount, api, everyWordAnswers, headers, onSale, openTask, page, paperShows, png, receive, sale, sql, submit, walk } from "./taraville-ui.mts";

// The transfer day through the real screens: over-loan tax, settlement paper, a short payment, the rest, and its receipt.
// Rules and refusals belong in taraville-transfer-day.check.mts and taraville-collection-points.check.mts, which need no browser.

// ---- Fixture: signed over the API with 10,000 booked, so 1,890,000 is left: 100,000 for the contract day and the rest for the transfer day.
const summary = (await onSale("sales_save_booking_summary", { p_input: { payment_method: "loan", mortgage_cents: "214000000", booking_cents: "1000000", contract_cents: "10000000", down_cents: "0" } })).document_id;
await onSale("sales_confirm_reservation", { p_summary_id: summary, p_has_id_card: true, p_has_house_registration: true });
await onSale("sales_receive_payment", { p_funds_confirmed: true, p_input: { kind: "booking", amount_cents: "1000000", method: "cash", paid_date: "2026-11-11",
  payer_name: "Synthetic payer", description: "Synthetic booking" } });
const proof = `${sale}/agreement/${randomUUID()}.png`;
assert.equal((await fetch(`${api}/storage/v1/object/sales-evidence/${proof}`, { method: "POST",
  headers: { ...headers, "Content-Type": "image/png", "x-upsert": "false" }, body: new Uint8Array(png).buffer })).status, 200);
await onSale("sales_save_property_contract_form", printedPaper());
await onSale("sales_sign_property_contract", { p_summary_id: summary, p_down_count: 0, p_evidence_path: proof });
sql(`update private.sales_cases set details=details||'{"model":"บ้านเดี่ยวชั้นเดียว"}' where id='${sale}'`);
const contractRow = sql(`select id from private.sales_instalments where case_id='${sale}' and is_active and label='วันทำสัญญา'`);
const transferCard = page.locator("section", { has: page.getByRole("heading", { name: "สรุปยอดวันโอน" }) }), oldFigure = page.getByText("มีเงินเข้าหรือแก้ใบเสร็จหลังออกใบนี้");
const ticked = () => page.locator('[aria-label="ประเภททรัพย์สิน"] [data-checked=true]').allInnerTexts();

await walk("Taraville transfer day in the browser", async () => {
  await openTask("transfer-amount");
  assert.equal(await page.getByLabel("ยอดที่กู้เกินราคาซื้อจริง (บาท)").inputValue(), "240000.00", "the loan on the booking summary, less the price");
  assert.equal(await page.getByLabel("ภาษีส่วนต่าง 4.3% (บาท)").inputValue(), "10320.00");
  await page.getByLabel("ค่าโอนกรรมสิทธิ์ (บาท)").fill("20000");
  await page.getByLabel("ค่ามิเตอร์น้ำและไฟฟ้า (บาท)").fill("15000");
  await everyWordAnswers();
  await page.locator('[data-go="customer.full_name"]').click();
  await page.getByText("ลงนามสัญญาแล้ว เปลี่ยนได้เฉพาะที่อยู่และเบอร์โทร").first().waitFor(); // signed: the name says why it is shut
  await page.keyboard.press("Escape");
  await page.locator('[data-go="customer.phone"]').click(); // the phone opens its form, with a reason
  await page.getByLabel("เบอร์โทรศัพท์").fill("0899999999");
  await page.getByLabel("เหตุผลที่แก้").fill("ลูกค้าเปลี่ยนเบอร์");
  await page.getByRole("button", { name: "บันทึกที่อยู่และเบอร์โทร" }).click();
  await page.locator('[data-go="customer.phone"]', { hasText: "0899999999" }).waitFor();
  assert.equal(await page.getByLabel("ค่าโอนกรรมสิทธิ์ (บาท)").inputValue(), "20000", "what was typed on the paper is still there");
  await page.getByText("ลูกค้าจ่ายวันโอน 1,935,320.00 บาท").waitFor(); // the total before it is saved
  await submit("บันทึกยอดวันโอน");
  await paperShows("settlement", ["ภาษีส่วนต่าง 4.3% (จาก 240,000.00) 10,320.00", "ยอดที่ลูกค้าต้องชำระวันโอน 1,935,320.00"]);
  console.log("ok: the form works out the over-loan tax and the settlement paper adds it");

  await page.goto(`/sales/${sale}?tab=documents#transfer`); // a link from before each stage had its own tab
  await page.waitForURL(/tab=transfer/);
  await transferCard.getByText("ฉบับปัจจุบัน").waitFor();
  assert.equal(await oldFigure.count(), 0, "a new statement is up to date");
  await openTask(`issue-invoice&row=${contractRow}`);
  assert.match((await ticked()).join(), /บ้านเดี่ยวชั้นเดียว/, "the form ticks the house type");
  await page.getByLabel("วันครบกำหนดชำระ").fill("2099-02-28");
  await page.getByRole("checkbox", { name: /ตรวจงวด ยอดเงิน/ }).check();
  await submit("ยืนยันออกใบแจ้งชำระ");
  await openTask(`prepare-instalment&row=${contractRow}`);
  await receive();
  await paperShows("receipt", ["วันทำสัญญา", "100,000.00"]);
  assert.equal((await ticked()).length, 1, "the receipt ticks one house type"); assert.match((await ticked())[0], /บ้านเดี่ยวชั้นเดียว/);
  await page.goto(`/sales/${sale}?tab=money`);
  await page.getByText("ประวัติใบแจ้งชำระ (1)").click();
  await page.getByRole("link", { name: /ใบแจ้งชำระ วันทำสัญญา/ }).click();
  await page.waitForURL(/\/sales\/documents\//);
  await page.getByRole("heading", { name: "ใบแจ้งชำระ" }).waitFor();
  console.log("ok: a paid invoice opens from the money tab, and papers tick the house type");

  await page.goto(`/sales/${sale}?tab=transfer`);
  await transferCard.getByText("ยอดเก่า").waitFor();
  await transferCard.getByText("คิดยอดวันโอนใหม่ก่อนส่งให้ลูกค้า").waitFor();
  await paperShows("settlement", ["1,935,320.00"]);
  assert.equal(await oldFigure.isVisible(), true, "the old statement says so on screen");
  await page.emulateMedia({ media: "print" });
  assert.equal(await oldFigure.isVisible(), false, "and not on the printed paper");
  await page.emulateMedia({ media: null });
  await openTask("transfer-amount");
  await submit("บันทึกยอดวันโอน");
  await paperShows("settlement", ["ยอดที่ลูกค้าต้องชำระวันโอน 1,835,320.00"]);
  assert.equal(await oldFigure.count(), 0, "a statement worked out again is up to date");
  console.log("ok: money received after the statement marks it as old until it is worked out again");

  await openTask("receive-transfer-day");
  await amount.fill("1790000");
  await page.getByRole("group", { name: "ยอดรับไม่ครบ ให้ตัดรายการไหนก่อน" }).getByRole("radio", { name: /ค่าบ้าน/ }).first().check();
  await receive();
  await openTask("receive-transfer-day");
  assert.equal(await amount.inputValue(), "45320.00", "house first leaves the charges");
  console.log("ok: a short payment clears the house first and leaves the charges");

  await receive();
  await paperShows("receipt", ["ค่าโอนกรรมสิทธิ์ 20,000.00", "ค่ามิเตอร์น้ำและไฟฟ้า 15,000.00", "ภาษีส่วนต่าง 10,320.00", "รวมทั้งสิ้น (บาท) 45,320.00"]);
  assert.equal(sql(`select sum((private.sales_invoice_totals(i.id)->>'outstanding_cents')::bigint) from private.sales_invoices i where i.case_id='${sale}' and i.cancelled_at is null`), "0");
  console.log("ok: the rest is received and its receipt lists every charge");
});
