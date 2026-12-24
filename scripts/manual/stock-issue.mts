import { randomUUID } from "node:crypto";
// @ts-expect-error Node runs this script directly.
import { assertEmpty, Camera, signInExecutive } from "./capture.mts";

// Stock manual, "เบิกสินค้า": the empty warehouse, choosing a project and a product, the quantity and its lots, the slip. Page: manual/src/content/docs/stock/issue.md
// Runs after stock-catalog.mts: it uses the products and the supplier that script leaves.
const product = "ปูนซีเมนต์ ตัวอย่าง 50 กก.";
assertEmpty("public.projects", "private.stock_openings", "private.stock_bills", "private.stock_slips");
const rpc = await signInExecutive();
const save = (name: string, input: Record<string, unknown>) => rpc(name, { ...input, p_request_id: randomUUID() });
const { products, suppliers } = await rpc("stock_catalog", {}) as { products: { id: string; name: string }[]; suppliers: { id: string }[] };
const idOf = (name: string) => products.find(item => item.name === name)!.id;

const project = await save("stock_register_project", { p_site_name: "โครงการตัวอย่าง", p_location: null });
const plot = await save("stock_save_plot", { p_project_id: project.id, p_plot_id: null, p_name: "แปลง 1", p_is_active: true });

/** 40 bags from the opening count, then 60 from a later bill: an issue of 50 shows the older lot going first. */
async function fillWarehouse() {
  const { settings } = await rpc("stock_opening_state", {});
  await save("stock_set_cutover", { p_date: "2026-12-01", p_version: settings.version });
  const opening = await save("stock_save_opening_draft", { p_id: null, p_version: null, p_lines: [
    { product_id: idOf(product), quantity: "40", pre_vat_cents: "600000", vat_cents: "0" },
    { product_id: idOf("เหล็กเส้น ตัวอย่าง 12 มม."), quantity: "100", pre_vat_cents: "2000000", vat_cents: "0" },
  ] });
  await save("stock_confirm_opening", { p_id: opening.id, p_version: opening.version, p_replaces_opening_id: null, p_reason: null });
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Bangkok" });
  const bill = await save("stock_save_bill_draft", { p_id: null, p_version: null,
    p_header: { supplier_id: suppliers[0].id, supplier_bill_no: "ตัวอย่าง-001", bill_date: today, vat_mode: "none", invoice_vat_cents: "0" },
    p_lines: [{ kind: "material", product_id: idOf(product), quantity: "60", unit_price_centi: "1600000" }] });
  await save("stock_confirm_bill", { p_id: bill.id, p_version: bill.version, p_acknowledge_duplicate: false, p_late_reason: null, p_overrides: [] });
}

await (await Camera.open()).run(async camera => {
  const { page } = camera;
  const button = (name: string | RegExp) => page.getByRole("button", { name, exact: true });
  const field = (id: string) => [page.locator(`label[for=${id}]`), page.locator(`#${id}`)];

  await camera.go("/stock/issue");
  await camera.shot("stock-22-a", [[page.getByRole("heading", { name: "เบิกสินค้า" }), page.getByText("ยังเบิกสินค้าไม่ได้")]]);
  await fillWarehouse();

  await camera.go("/stock");
  await camera.shot("stock-19-a", [page.locator("main").getByRole("link", { name: "เบิกสินค้า" })]);

  await camera.go("/stock/issue");
  await page.locator("#issue-project").selectOption(project.id);
  await page.locator("#issue-plot").selectOption(plot.id);
  await page.locator("#issue-pick").selectOption(idOf(product));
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
