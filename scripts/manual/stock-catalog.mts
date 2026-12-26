import { randomUUID } from "node:crypto";
// @ts-expect-error Node runs this script directly.
import { assertEmpty, Camera, signInExecutive } from "./capture.mts";

// Stock manual, "สินค้าและผู้ขาย": the menu, the tabs, adding a product and a supplier, editing and deactivating. Page: manual/src/content/docs/stock/catalog.md
const product = "ปูนซีเมนต์ ตัวอย่าง 50 กก.";
const supplier = { "ชื่อผู้ขาย": "ร้านวัสดุ ตัวอย่าง จำกัด", "เลขผู้เสียภาษี": "0000000000000", "ผู้ติดต่อ": "คุณตัวอย่าง หนึ่ง", "โทร": "080-000-0011", "ที่อยู่": "ที่อยู่ตัวอย่าง 1 ถนนตัวอย่าง" };

assertEmpty("private.stock_products", "private.stock_suppliers", "private.stock_units");
const rpc = await signInExecutive();
const unit: Record<string, string> = {};
for (const label of ["ถุง", "เส้น", "แผ่น", "ลบ.ม."]) unit[label] = (await rpc("stock_save_unit", { p_id: null, p_label: label, p_is_active: true, p_request_id: randomUUID() })).id;
for (const [name, label, decimals] of [["เหล็กเส้น ตัวอย่าง 12 มม.", "เส้น", 0], ["ทรายหยาบ ตัวอย่าง", "ลบ.ม.", 1], ["แผ่นยิปซัม ตัวอย่าง 9 มม.", "แผ่น", 0]] as const) {
  await rpc("stock_save_product", { p_id: null, p_name: name, p_unit_id: unit[label], p_qty_decimals: decimals, p_is_active: true, p_version: null, p_request_id: randomUUID() });
}
await rpc("stock_save_supplier", { p_id: null, p_name: "หจก. ค้าวัสดุ ตัวอย่าง", p_tax_id: "0000000000000", p_contact: "คุณตัวอย่าง สอง", p_phone: "080-000-0012",
  p_address: "ที่อยู่ตัวอย่าง 2", p_is_active: true, p_version: null, p_request_id: randomUUID() });

await (await Camera.open()).run(async camera => {
  const { page } = camera;
  const tab = (name: string) => page.getByRole("navigation", { name: "หมวดรายการ" }).getByRole("link", { name: new RegExp(`^${name} ?\\d*$`) }); // the tab ends with its count
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const dialog = page.getByRole("dialog");
  const field = (name: string) => [dialog.locator("label", { hasText: name }), dialog.getByLabel(name, { exact: true })];

  await camera.go("/stock/catalog");
  await camera.shot("stock-02-a", [camera.menu("สินค้าและผู้ขาย"), [tab("สินค้า"), tab("หมวดค่าใช้จ่าย")]]);

  await camera.shot("stock-03-a", [tab("สินค้า"), button("เพิ่มสินค้า")]);
  await button("เพิ่มสินค้า").click();
  await dialog.getByLabel("ชื่อสินค้า").fill(product);
  await dialog.getByLabel("หน่วย").selectOption({ label: "ถุง" });
  await dialog.getByLabel("ทศนิยมของจำนวน").selectOption("0");
  await camera.shot("stock-03-b", [field("ชื่อสินค้า"), field("หน่วย"), field("ทศนิยมของจำนวน"), dialog.getByRole("button", { name: "เพิ่มสินค้า" })]);
  await dialog.getByRole("button", { name: "เพิ่มสินค้า" }).click();
  await page.getByRole("link", { name: product }).waitFor();

  await camera.go("/stock/catalog?tab=suppliers");
  await camera.shot("stock-05-a", [tab("ผู้ขาย"), button("เพิ่มผู้ขาย")]);
  await button("เพิ่มผู้ขาย").click();
  for (const [label, value] of Object.entries(supplier)) await dialog.getByLabel(label, { exact: true }).fill(value);
  await camera.shot("stock-05-b", [[...field("ชื่อผู้ขาย"), ...field("ที่อยู่")], dialog.getByRole("button", { name: "เพิ่มผู้ขาย" })]);
  await dialog.getByRole("button", { name: "เพิ่มผู้ขาย" }).click();
  await page.getByRole("link", { name: supplier["ชื่อผู้ขาย"] }).waitFor();

  await camera.go("/stock/catalog");
  await camera.shot("stock-06-a", [page.getByRole("link", { name: product })]);
  await page.getByRole("link", { name: product }).click();
  await page.waitForURL("**/stock/catalog/products/**");
  const deactivate = page.locator("summary", { hasText: "ปิดใช้งานสินค้า" });
  await deactivate.click();
  await camera.shot("stock-06-b", [button("บันทึกสินค้า"), [deactivate, button("ยืนยันปิดใช้งาน")]], 1000);
});
