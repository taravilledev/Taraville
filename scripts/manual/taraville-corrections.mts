import { randomUUID } from "node:crypto";
// @ts-expect-error Node runs this script directly.
import { Camera, samplePhoto, signInExecutive, sql } from "./capture.mts";
// @ts-expect-error Node runs this script directly.
import { freePlot, latestSale, newLead, onSale, openTask, send } from "./taraville-story.mts";

// Taraville manual, "เมื่อต้องแก้หรือยกเลิก". Page: manual/src/content/docs/taraville/corrections.md
// Makes its own reserved sale on a free plot each run. The refund is asked by one executive and approved by another.
const second = `${process.env.MANUAL_USER ?? "admin"}2`;
await signInExecutive(second, "ผู้บริหารคนที่สอง (ตัวอย่าง)");
const rpc = await signInExecutive();
const today = new Date().toLocaleDateString("en-CA");
const lead = await newLead(rpc, "ปิติ");
await rpc("sales_create_case", { p_lead_id: lead, p_project_id: null, p_unit_id: (await freePlot(rpc)).id, p_customer_id: null, p_request_id: randomUUID() });
const sale = latestSale("ปิติ");
await freePlot(rpc); // a second free plot for the change of plot
const summary = (await onSale(rpc, sale, "sales_save_booking_summary", { p_input: { payment_method: "cash", booking_cents: "1000000", contract_cents: "10000000", down_cents: "0" } })).document_id;
await onSale(rpc, sale, "sales_confirm_reservation", { p_summary_id: summary, p_has_id_card: true, p_has_house_registration: true });
const proof = await samplePhoto("หลักฐานตัวอย่าง");
const file = { name: "proof.png", mimeType: "image/png", buffer: proof };
/** Chooses the sample file. A plain form then asks for a second press; an attach box uploads by itself. */
const attach = async ({ page }: { page: Camera["page"] }) => {
  await page.locator('input[type="file"]').first().setInputFiles(file);
  const send = page.getByRole("button", { name: "อัปโหลดหลักฐาน" });
  const done = page.getByText("อัปโหลดสำเร็จแล้ว").or(page.getByText("✓ แนบแล้ว proof.png"));
  await send.or(done).first().waitFor();
  if (await send.isVisible()) await send.click();
  await done.waitFor();
};

await (await Camera.open()).run(async camera => {
  const { page } = camera;
  const input = (name: string) => page.getByLabel(name, { exact: true });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await camera.go(`/sales/${sale}`);
  await button("จัดการโครงการ").click();
  await page.waitForTimeout(600); // the menu fades in
  await camera.shot("taraville-corrections-a", [button("จัดการโครงการ"), page.getByText("ยกเลิกการจอง/สัญญา", { exact: true })], 900);

  // An invoice nobody has paid, cancelled.
  await openTask(camera, sale, "issue-booking-invoice");
  await input("วันครบกำหนดชำระ").fill(today);
  await page.getByRole("checkbox").check();
  await send(camera, "ยืนยันออกใบแจ้งชำระ");
  const invoice = sql(`select id from private.sales_documents where case_id='${sale}' and kind='invoice'`);
  await openTask(camera, sale, `cancel-invoice&row=${invoice}`);
  await input("เหตุผลที่ยกเลิก").fill("ออกผิดวัน (ตัวอย่าง)");
  await page.getByRole("checkbox").check();
  await send(camera, "ยืนยันยกเลิกใบแจ้งชำระ");

  // The booked plot changes before the contract is signed.
  await openTask(camera, sale, "change-unit");
  await input("แปลงใหม่").selectOption({ index: 1 });
  await input("ราคาสุทธิที่ตกลงใหม่ (บาท)").fill("2000000");
  await input("เหตุผล").fill("ลูกค้าขอเปลี่ยนแปลง (ตัวอย่าง)");
  await attach(camera);
  await page.getByRole("checkbox", { name: /ตรวจสอบข้อตกลง/ }).check();
  await send(camera, "ยืนยันเปลี่ยนแปลงที่จอง");

  // A new plot needs a new summary and reservation before money is received on them.
  const next = (await onSale(rpc, sale, "sales_save_booking_summary", { p_input: { payment_method: "cash", booking_cents: "1000000", contract_cents: "10000000", down_cents: "0" } })).document_id;
  await onSale(rpc, sale, "sales_confirm_reservation", { p_summary_id: next, p_has_id_card: true, p_has_house_registration: true });
  await onSale(rpc, sale, "sales_receive_payment", { p_funds_confirmed: true, p_input: { kind: "booking", amount_cents: "1000000", method: "cash", paid_date: today, payer_name: "คุณ ปิติ ตัวอย่าง", description: "เงินจอง" } });

  const receipt = sql(`select id from private.sales_documents where case_id='${sale}' and kind='receipt' order by created_at desc limit 1`);
  await openTask(camera, sale, `fix-receipt&row=${receipt}`);
  await camera.shot("taraville-corrections-b", [page.getByText("ข้อความผิด", { exact: true }), page.getByText("ยอดรับจริงผิด", { exact: true }), input("เหตุผล")], 1300);

  await openTask(camera, sale, "close");
  await page.getByText("คืนเงินทั้งหมด", { exact: true }).click();
  await input("เหตุผลที่ยกเลิก").fill("ลูกค้าขอยกเลิก (ตัวอย่าง)");
  await attach(camera);
  await page.getByRole("checkbox", { name: /ยืนยันยกเลิก/ }).check();
  await camera.shot("taraville-corrections-c", [page.getByText("คืนเงินทั้งหมด", { exact: true }), page.getByRole("checkbox", { name: /ยืนยันยกเลิก/ }).locator("xpath=.."), button("ยืนยันยกเลิก")], 1300);
  await send(camera, "ยืนยันยกเลิก");

  await openTask(camera, sale, "request-refund");
  await input("คืนจากยอดรับ").selectOption({ index: 1 });
  await input("ยอดขอคืน (บาท)").fill("10000");
  await input("เหตุผลและข้อตกลงคืนเงิน").fill("คืนเงินจองทั้งหมดตามข้อตกลงยกเลิก (ตัวอย่าง)");
  await send(camera, "ส่งคำขอคืนเงิน");
});

const refund = sql(`select id from private.sales_refund_requests where case_id='${sale}'`);
await (await Camera.open(second)).run(async camera => {
  const { page } = camera;
  await openTask(camera, sale, `decide-refund&row=${refund}`);
  await page.getByLabel("เหตุผลประกอบ", { exact: true }).fill("ตรงกับข้อตกลง (ตัวอย่าง)");
  await camera.shot("taraville-corrections-d", [page.getByLabel("ผลพิจารณา", { exact: true }), page.getByRole("button", { name: "บันทึกผลพิจารณา" })], 900);
  await send(camera, "บันทึกผลพิจารณา");
});

await (await Camera.open()).run(async camera => {
  const { page } = camera;
  await openTask(camera, sale, `pay-refund&row=${refund}`);
  await page.getByLabel("วันที่จ่ายเงินจริง", { exact: true }).fill(today);
  await attach(camera);
  await page.getByRole("checkbox", { name: /ตรวจสอบว่าจ่ายเงินจริง/ }).check();
  await camera.shot("taraville-corrections-e", [page.getByLabel("วันที่จ่ายเงินจริง", { exact: true }), page.getByRole("button", { name: "ยืนยันจ่ายคืนเงินจริง" })], 1200);
  await send(camera, "ยืนยันจ่ายคืนเงินจริง");
});
console.log(sql(`select status, (select count(*) from private.sales_payouts p where p.case_id=c.id) from private.sales_cases c where id='${sale}'`));
