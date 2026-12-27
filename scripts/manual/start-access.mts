// @ts-expect-error Node runs this script directly.
import { Camera, signInExecutive, sql } from "./capture.mts";

// Start manual, "สิทธิ์พนักงาน": the staff list, one person's sales rights, the summary before saving. Page: manual/src/content/docs/start/access.md
// Runs after start-index.mts. Saves nothing: the summary is closed again.
const executive = process.env.MANUAL_USER ?? "admin";
await signInExecutive(executive);
const staff = sql("select id from public.staff where full_name='พนักงานต้อนรับ (ตัวอย่าง)'");

await (await Camera.open(executive)).run(async camera => {
  const { page } = camera;
  const main = page.locator("main");

  await camera.go("/sales/settings/permissions");
  await camera.shot("start-access-a", [
    camera.menu("ตั้งค่า"),
    page.getByRole("navigation", { name: "หมวดตั้งค่า" }).getByRole("link", { name: "สิทธิ์พนักงาน" }),
    main.getByRole("link", { name: "พนักงานต้อนรับ (ตัวอย่าง)" }),
  ]);

  await camera.go(`/sales/settings/permissions?staff=${staff}`);
  const refund = page.getByRole("checkbox", { name: "อนุมัติคืนเงิน" });
  const row = main.getByRole("listitem").filter({ has: refund });
  await row.scrollIntoViewIfNeeded();
  await refund.check();
  const review = page.getByRole("button", { name: "ตรวจและบันทึก" });
  await camera.shot("start-access-b", [row, review]);
  await review.click();
  const save = page.getByRole("button", { name: "บันทึกสิทธิ์", exact: true });
  await camera.shot("start-access-c", [page.getByRole("button", { name: "กลับไปแก้" }), save]);
  await page.getByRole("button", { name: "กลับไปแก้" }).click();
});
