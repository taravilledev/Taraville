// @ts-expect-error Node runs this script directly.
import { assertEmpty, Camera, signInExecutive } from "./capture.mts";

// Stock manual, "ไซต์ก่อสร้าง": adding a site, its company and type, what it has cost. Page: manual/src/content/docs/stock/sites.md
// Runs after stock-issue.mts: the last picture shows the cost of the slip made there.
assertEmpty("public.projects where site_name = 'บ้านตัวอย่าง ซอย 5'");
await signInExecutive();

await (await Camera.open()).run(async camera => {
  const { page } = camera;
  const button = (name: string | RegExp) => page.getByRole("button", { name, exact: true });
  const main = page.locator("main");

  await camera.go("/stock/projects");
  await camera.shot("stock-14-a", [camera.menu("ไซต์ก่อสร้าง"), button("เพิ่มไซต์")]);

  await button("เพิ่มไซต์").click();
  const dialog = page.getByRole("dialog");
  await dialog.locator("#register-site").fill("บ้านตัวอย่าง ซอย 5");
  await dialog.locator("#register-location").fill("ที่ตั้งตัวอย่าง");
  await dialog.locator("#register-plot").fill("แปลง 1");
  await camera.shot("stock-14-b", [[dialog.getByText("ชื่อไซต์", { exact: true }), dialog.locator("#register-plot")], dialog.getByRole("button", { name: "ลงทะเบียนไซต์" })]);
  await dialog.getByRole("button", { name: "ลงทะเบียนไซต์" }).click();
  await dialog.waitFor({ state: "hidden" });

  await camera.go("/stock/projects");
  await main.getByRole("link", { name: "ไซต์ตัวอย่าง", exact: true }).click();
  await page.waitForURL(/\/stock\/projects\/[0-9a-f-]{36}/);
  await page.getByRole("radio").first().check();
  await camera.shot("stock-14-c", [page.getByRole("group", { name: "บริษัทและประเภท" }), button("บันทึกบริษัทและประเภท")], 1000);
  await button("บันทึกบริษัทและประเภท").click();
  await page.waitForLoadState("networkidle");
  const cost = main.locator("section, div", { has: page.getByRole("heading", { name: "ต้นทุนไซต์", exact: true }) }).last();
  await camera.shot("stock-14-d", [cost.getByRole("navigation", { name: "เลือกแปลง" }), cost.locator("dl")], 1000);
});
