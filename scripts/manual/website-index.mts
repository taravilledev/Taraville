import { randomUUID } from "node:crypto";
// @ts-expect-error Node runs this script directly.
import { Camera, signInExecutive, sql } from "./capture.mts";

// Website manual, "ภาพรวม": where the web content of a House Model and a Development is opened. Page: manual/src/content/docs/website/index.md
// Creates the sample House Model website-models.mts edits, once.
const executive = process.env.MANUAL_USER ?? "admin";
const rpc = await signInExecutive(executive);
if (sql("select count(*) from private.sales_house_models where code='BKP-WEB'") === "0") await rpc("sales_save_house_model", {
  p_id: null, p_expected_version: null, p_brand: "BAAN_KUNAPAP", p_code: "BKP-WEB", p_name: "บ้านหน้าเว็บตัวอย่าง", p_series: "ตัวอย่าง",
  p_storeys: 1, p_bedrooms: 3, p_bathrooms: 2, p_parking: 1, p_usable_area_m2: 120, p_min_land_wah2: 60, p_frontage_m: 12, p_depth_m: 16,
  p_is_active: true, p_request_id: randomUUID(),
});

await (await Camera.open(executive)).run(async camera => {
  const { page } = camera;
  await camera.go("/sales/settings/catalog?view=models&q=BKP-WEB");
  await camera.shot("website-index-a", [
    camera.menu("ตั้งค่า"),
    page.getByRole("navigation", { name: "มุมมองข้อมูลกลาง" }),
    page.getByRole("button", { name: "หน้าเว็บแบบบ้าน BKP-WEB" }),
  ]);
});
