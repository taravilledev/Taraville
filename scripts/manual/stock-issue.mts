import { randomUUID } from "node:crypto";
// @ts-expect-error Node runs this script directly.
import { assertEmpty, Camera, signInExecutive } from "./capture.mts";

// Stock manual, "เบิกสินค้า": choosing a site and a product, the quantity and its lots, the slip. Page: manual/src/content/docs/stock/issue.md
// Runs after stock-catalog.mts and stock-opening.mts: it issues the 40 bags counted there. The picture of the empty warehouse is taken there too.
// The two pictures of "ของในคลัง" are taken here, while the store holds two lots of the same product. Page: manual/src/content/docs/stock/on-hand.md
const product = "ปูนซีเมนต์ ตัวอย่าง 50 กก.";
assertEmpty("public.projects", "private.stock_bills", "private.stock_slips");
const rpc = await signInExecutive();
const save = (name: string, input: Record<string, unknown>) => rpc(name, { ...input, p_request_id: randomUUID() });
const { products, suppliers } = await rpc("stock_catalog", {}) as { products: { id: string; name: string }[]; suppliers: { id: string }[] };
const productId = products.find(item => item.name === product)!.id;

const project = await save("stock_register_project", { p_site_name: "ไซต์ตัวอย่าง", p_location: null });
const plot = await save("stock_save_plot", { p_project_id: project.id, p_plot_id: null, p_name: "แปลง 1", p_is_active: true });

// 60 more bags from a later bill: an issue of 50 shows the older lot going first.
const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Bangkok" });
const bill = await save("stock_save_bill_draft", { p_id: null, p_version: null,
  p_header: { supplier_id: suppliers[0].id, supplier_bill_no: "ตัวอย่าง-001", bill_date: today, vat_mode: "added", invoice_vat_cents: "67200" },
  p_lines: [{ kind: "material", product_id: productId, quantity: "60", unit_price_centi: "1600000" }] });
await save("stock_confirm_bill", { p_id: bill.id, p_version: bill.version, p_acknowledge_duplicate: false, p_late_reason: null, p_overrides: [] });

await (await Camera.open()).run(async camera => {
  const { page } = camera;
  const button = (name: string | RegExp) => page.getByRole("button", { name, exact: true });
  const field = (id: string) => [page.locator(`label[for=${id}]`), page.locator(`#${id}`)];

  await camera.go("/stock/on-hand");
  await camera.shot("stock-19-a", [camera.menu("ของในคลัง"), page.locator("main").getByRole("link", { name: "เบิกสินค้า", exact: true })]);

  const row = page.getByRole("row", { name: product });
  await row.getByRole("link").first().click();
  await page.waitForURL(/product=/);
  await camera.shot("stock-15-a", [camera.menu("ของในคลัง"), [page.getByRole("link", { name: /^มีของ/ }), page.getByRole("link", { name: /^หมด/ })], row]);
  await camera.shot("stock-15-b", [page.getByRole("region", { name: product }).locator("ol"), page.getByRole("link", { name: "เบิกสินค้านี้" })]);

  await camera.go("/stock/issue");
  await page.locator("#issue-project").selectOption(project.id);
  await page.locator("#issue-plot").selectOption(plot.id);
  await page.locator("#issue-pick").selectOption(productId);
  const add = button(/เพิ่มสินค้า$/);
  await camera.shot("stock-19-b", [[...field("issue-project"), ...field("issue-plot")], field("issue-pick"), add]);

  await add.click();
  const quantity = page.getByLabel(`จำนวนที่เบิก ${product}`);
  await quantity.fill("50");
  // The box under the lot text, not the whole cell: the cell's edge touches the cost column.
  await camera.shot("stock-20-a", [[quantity, page.getByRole("row", { name: product }).getByRole("cell").nth(3).locator("div").first()]], 900);

  await button("เลือกเอง").click();
  const dialog = page.getByRole("dialog");
  await camera.shot("stock-20-b", [dialog.locator("ul"), dialog.getByRole("button", { name: "ใช้ลำดับอัตโนมัติ" })]);
  await dialog.getByRole("button", { name: "ใช้ลำดับอัตโนมัติ" }).click();

  await camera.shot("stock-21-a", [button("ยืนยันเบิก")], 900);
  await button("ยืนยันเบิก").click();
  await page.waitForURL("**/stock/slips/**");
  await camera.shot("stock-21-b", [button("พิมพ์ใบเบิก")]);
});
