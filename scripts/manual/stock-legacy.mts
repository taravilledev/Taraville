// @ts-expect-error Node runs this script directly.
import { assertEmpty, Camera, signInExecutive, sql } from "./capture.mts";

// Stock manual, "ของจากระบบเก่า": choosing which old products to keep. Page: manual/src/content/docs/stock/legacy.md
assertEmpty("private.stock_legacy_items");
await signInExecutive();
sql(`insert into private.stock_legacy_items(kind,legacy_id,name,unit_label,times_bought,last_bought,last_price_centi) values
  ('product','ตัวอย่าง-1','ทรายหยาบ ตัวอย่าง','คิว',42,'2026-09-28',4800000),
  ('product','ตัวอย่าง-2','หินคลุก ตัวอย่าง','คิว',31,'2026-09-14',5200000),
  ('product','ตัวอย่าง-3','ตะปู ตัวอย่าง 2 นิ้ว','กก.',18,'2026-08-30',450000),
  ('product','ตัวอย่าง-4','สีรองพื้น ตัวอย่าง','ถัง',2,'2025-03-05',12500000),
  ('supplier','ตัวอย่าง-5','ร้านทราย ตัวอย่าง',null,27,'2026-09-28',null)`);

await (await Camera.open()).run(async camera => {
  const { page } = camera;
  const main = page.locator("main");

  await camera.go("/stock/catalog");
  await camera.shot("stock-08-a", [camera.menu("สินค้าและผู้ขาย"), main.getByRole("link", { name: "ของจากระบบเก่า" })]);

  await camera.go("/stock/catalog/legacy");
  await page.getByLabel("เลือก ทรายหยาบ ตัวอย่าง").check();
  await page.getByLabel("เลือก หินคลุก ตัวอย่าง").check();
  await camera.shot("stock-08-b", [page.getByRole("navigation", { name: "ประเภทรายการ" }), page.getByRole("region", { name: "รายการที่เลือก" }), page.getByRole("group", { name: "สถานะ" })]);
});
