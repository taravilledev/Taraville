// @ts-expect-error Node runs this script directly.
import { Camera, signInExecutive, sql } from "./capture.mts";

// Start manual, "รายงาน": the four tabs of an Executive and the Lead report of Staff. Page: manual/src/content/docs/start/reports.md
// Runs last, so the sample projects of both companies exist. Reads only; depends on no name or amount.
const executive = process.env.MANUAL_USER ?? "admin";
await signInExecutive(executive);
await signInExecutive("manualstartstaff", "พนักงานต้อนรับ (ตัวอย่าง)");
sql("update public.staff set role='sale' where full_name='พนักงานต้อนรับ (ตัวอย่าง)'"); // signing in made them an Executive

await (await Camera.open(executive)).run(async camera => {
  const { page } = camera;
  const main = page.locator("main");
  const link = (name: string | RegExp) => main.getByRole("link", { name, exact: true });
  const tabs = page.getByRole("navigation", { name: "หัวข้อรายงาน" });
  const outputs = [link("ส่งออก CSV"), link("พิมพ์ / PDF")];

  await camera.go("/reports");
  await camera.shot("start-reports-a", [tabs, page.getByRole("navigation", { name: "ความยาวของช่วง" }), outputs]);

  await camera.go("/reports/bills");
  await camera.shot("start-reports-b", [page.getByRole("navigation", { name: "แบรนด์" }), page.getByRole("navigation", { name: "หัวข้อ", exact: true }), page.getByRole("searchbox", { name: "ค้นหาใบ" })]);

  await camera.go("/summary");
  await camera.shot("start-reports-c", [outputs, main.getByRole("button", { name: "เลือกเฉพาะบางโครงการ…" })]);

  await page.addInitScript(() => { window.print = () => {}; });
  await camera.go("/leads/report");
  await main.getByRole("button", { name: "พิมพ์ / PDF" }).click();
  const dialog = page.getByRole("dialog", { name: "พิมพ์ / PDF" });
  await camera.shot("start-reports-d", [dialog.getByRole("button", { name: "เลือกเฉพาะบางราย…" }), dialog.getByRole("button", { name: "พิมพ์", exact: true })]);
});

await (await Camera.open("manualstartstaff")).run(async camera => {
  const { page } = camera;
  await camera.go("/leads/report");
  await camera.shot("start-reports-e", [camera.menu("รายงาน Lead"), page.getByRole("note").first(), page.locator("main").getByRole("button", { name: "พิมพ์ / PDF" })]);
});
