// @ts-expect-error Node runs this script directly.
import { assertEmpty, Camera, signInExecutive } from "./capture.mts";

// Stock manual, "บิลซื้อ": the shop's bill, its lines, the money, confirming it. Page: manual/src/content/docs/stock/bills.md
// Runs after stock-issue.mts: one line goes to the store and one straight to "ไซต์ตัวอย่าง".
assertEmpty("private.stock_bills where supplier_bill_no = 'ตัวอย่าง-002'");
const rpc = await signInExecutive();
const { products, suppliers } = await rpc("stock_catalog", {}) as { products: { id: string; name: string }[]; suppliers: { id: string }[] };
const productId = (name: string) => products.find(item => item.name.startsWith(name))!.id;

await (await Camera.open()).run(async camera => {
  const { page } = camera;
  const button = (name: string | RegExp) => page.getByRole("button", { name, exact: true });
  const input = (name: string) => page.getByLabel(name, { exact: true });
  const field = (name: string) => [page.getByText(name, { exact: true }), input(name)];
  const main = page.locator("main");
  const lines = page.getByRole("list", { name: "รายการในบิล" }).getByRole("listitem");

  await camera.go("/stock/bills");
  await camera.shot("stock-16-a", [camera.menu("บิลซื้อ"), main.getByRole("link", { name: "บันทึกบิลซื้อ" })]);

  await camera.go("/stock/bills/new");
  await input("ผู้ขาย *").selectOption(suppliers[0].id);
  await input("เลขที่บิลของผู้ขาย *").fill("ตัวอย่าง-002");
  await input("วันที่บิล *").fill(new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Bangkok" }));
  await page.getByText("เลือก VAT ให้ตามบิลล่าสุดของผู้ขายนี้").waitFor(); // it pushes the lines down
  await camera.shot("stock-16-b", [[...field("ผู้ขาย *"), ...field("VAT ในบิล *")]]);

  await button("เพิ่มสินค้า").click();
  await lines.nth(0).getByLabel("สินค้า").selectOption(productId("ปูนซีเมนต์"));
  await lines.nth(0).getByLabel(/^จำนวน/).fill("20");
  await lines.nth(0).getByLabel("ราคาต่อหน่วย").fill("160");
  await button("เพิ่มสินค้า").click();
  await lines.nth(1).getByLabel("สินค้า").selectOption(productId("เหล็กเส้น"));
  await lines.nth(1).getByLabel(/^จำนวน/).fill("30");
  await lines.nth(1).getByLabel("ราคาต่อหน่วย").fill("210");
  await camera.choose(lines.nth(1).getByLabel("ของไปที่ไหน"), "ไซต์ตัวอย่าง");
  await button("เพิ่มค่าใช้จ่าย เช่น ค่าส่ง").click();
  await camera.choose(lines.nth(2).getByLabel("หมวดค่าใช้จ่าย"), "ค่าขนส่ง");
  await lines.nth(2).getByLabel("ราคาต่อหน่วย").fill("500");
  await camera.choose(lines.nth(2).getByLabel("ของไปที่ไหน"), "ไซต์ตัวอย่าง");
  await camera.shot("stock-17-a", [[button("เพิ่มสินค้า"), button("เพิ่มส่วนลด")], lines.nth(1).getByLabel("ของไปที่ไหน"), [...field("ของทุกบรรทัดไปที่"), button("ใช้กับทุกบรรทัด")]], 1000);

  await button("คิด 7%").click();
  await camera.shot("stock-18-a", [[...field("VAT ตามบิล"), button("คิด 7%")], main.locator("dl"), button("บันทึกร่าง")], 1150);
  await button("บันทึกร่าง").click();
  await page.waitForURL(/\/stock\/bills\/[0-9a-f-]{36}/);
  const draft = new URL(page.url()).pathname;

  await camera.go("/stock/bills");
  await camera.shot("stock-18-e", [page.getByRole("region", { name: "ร่างที่รอยืนยัน" }).getByRole("listitem")]);

  await camera.go(draft);
  await camera.shot("stock-18-b", [main.getByText("แนบไฟล์", { exact: true }), button("ตรวจก่อนยืนยัน")], 1400);
  await button("ตรวจก่อนยืนยัน").click();
  await page.getByRole("checkbox").check();
  await camera.shot("stock-18-c", [[page.getByRole("heading", { name: "ตรวจก่อนยืนยัน" }).locator("xpath=following-sibling::ul[1]"), main.getByText(/^ยืนยันแล้วแก้ไม่ได้/)], [page.getByText("ยืนยันว่าบิลนี้ถูกต้อง"), button("ยืนยันบิล")]], 900);
  await button("ยืนยันบิล").click();
  await page.getByRole("heading", { name: "ของและเงินไปที่ไหน" }).waitFor();
  await camera.shot("stock-18-d", [[page.getByRole("heading", { name: "ของและเงินไปที่ไหน" }), page.getByText("ใบเบิกอัตโนมัติ")]]);
});
