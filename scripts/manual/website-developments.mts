import { randomUUID } from "node:crypto";
// @ts-expect-error Node runs this script directly.
import { Camera, signInExecutive, sql } from "./capture.mts";

// Website manual, "หน้าเว็บของโครงการ": the same form on a Development. Page: manual/src/content/docs/website/developments.md
// Creates its sample Development once. Nothing is published.
const executive = process.env.MANUAL_USER ?? "admin";
const rpc = await signInExecutive(executive);
const name = "โครงการหน้าเว็บตัวอย่าง";
if (sql(`select count(*) from private.sales_developments where name='${name}'`) === "0") await rpc("sales_save_development", {
  p_id: null, p_expected_version: null, p_name: name, p_address: "ที่อยู่ตัวอย่าง", p_location: {}, p_land_price_per_wah_cents: null,
  p_is_active: true, p_request_id: randomUUID(),
});
const id = sql(`select id from private.sales_developments where name='${name}'`);

await (await Camera.open(executive)).run(async camera => {
  const { page } = camera;
  await camera.go(`/sales/settings/catalog?project=${id}`);
  await camera.shot("website-developments-a", [page.locator("main").getByRole("button", { name: "หน้าเว็บ", exact: true })]);

  await camera.go(`/sales/settings/catalog?project=${id}&drawer=web-project`);
  const drawer = page.locator("dialog[open]");
  const slug = drawer.getByLabel("ลิงก์ (slug)", { exact: true });
  await slug.fill("sample-project");
  await camera.shot("website-developments-b", [drawer.getByRole("group", { name: "สถานะบนเว็บ" }), slug,
    drawer.getByRole("button", { name: "บันทึกหน้าเว็บ" })], 1600);
});
