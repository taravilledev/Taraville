import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
// @ts-expect-error Node runs this check directly.
import { amount, api, headers, onSale, openTask, page, paperShows, png, receive, sale, sql, submit, walk } from "./taraville-ui.mts";

// The transfer day through the real screens: over-loan tax, settlement paper, a short payment, the rest, and its receipt.
// Rules and refusals belong in taraville-transfer-day.check.mts and taraville-collection-points.check.mts, which need no browser.

// ---- Fixture: signed over the API with 10,000 booked, so 1,890,000 is left for the transfer day.
const summary = (await onSale("sales_save_booking_summary", { p_input: { payment_method: "cash", booking_cents: "1000000", contract_cents: "0", down_cents: "0" } })).document_id;
await onSale("sales_confirm_reservation", { p_summary_id: summary, p_has_id_card: true, p_has_house_registration: true });
await onSale("sales_receive_payment", { p_funds_confirmed: true, p_input: { kind: "booking", amount_cents: "1000000", method: "cash", paid_date: "2026-11-11",
  payer_name: "Synthetic payer", description: "Synthetic booking" } });
const proof = `${sale}/agreement/${randomUUID()}.png`;
assert.equal((await fetch(`${api}/storage/v1/object/sales-evidence/${proof}`, { method: "POST",
  headers: { ...headers, "Content-Type": "image/png", "x-upsert": "false" }, body: new Uint8Array(png).buffer })).status, 200);
await onSale("sales_sign_property_contract", { p_summary_id: summary, p_down_count: 0, p_evidence_path: proof });

await walk("Taraville transfer day in the browser", async () => {
  await openTask("transfer-amount");
  await page.getByLabel("ยอดที่กู้เกินราคาซื้อจริง (บาท)").fill("240000");
  assert.equal(await page.getByLabel("ภาษีส่วนต่าง 4.3% (บาท)").inputValue(), "10320.00");
  await page.getByLabel("ค่าโอนกรรมสิทธิ์ (บาท)").fill("20000");
  await page.getByLabel("ค่ามิเตอร์น้ำและไฟฟ้า (บาท)").fill("15000");
  await submit("บันทึกยอดวันโอน");
  await paperShows("settlement", ["ภาษีส่วนต่าง 4.3% (จาก 240,000.00) 10,320.00", "ยอดที่ลูกค้าต้องชำระวันโอน 1,935,320.00"]);
  console.log("ok: the form works out the over-loan tax and the settlement paper adds it");

  await openTask("receive-transfer-day");
  await amount.fill("1890000");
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
