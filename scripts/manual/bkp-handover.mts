// @ts-expect-error Node runs this script directly.
import { Camera } from "./capture.mts";
// @ts-expect-error Node runs this script directly.
import { bkpCase, today, user } from "./bkp-story.mts";

// BKP manual, "ส่งมอบและปิดโครงการ". Page: manual/src/content/docs/bkp/handover.md
const { id } = await bkpCase("paid");

await (await Camera.open(user)).run(async camera => {
  const { page } = camera;
  const main = page.locator("main").last();
  const left = () => page.waitForURL(url => !url.search.includes("task="), { timeout: 30000 });

  await camera.go(`/sales/${id}?tab=handover`);
  const record = main.getByRole("link", { name: "บันทึกวันส่งมอบบ้าน" }).last();
  await camera.shot("bkp-handover-a", [main.getByRole("link", { name: /ส่งมอบบ้าน$/ }).first(), record]);

  await camera.go(`/sales/${id}?task=record-handover`);
  await page.locator("[name=handover_date]").fill(today);
  await camera.shot("bkp-handover-b", [page.locator("[name=handover_date]"), main.getByRole("button", { name: "บันทึกวันส่งมอบบ้าน" })]);
  await main.getByRole("button", { name: "บันทึกวันส่งมอบบ้าน" }).click();
  await left();

  await camera.go(`/sales/${id}?task=complete-case`);
  for (const box of await main.locator("input[type=checkbox]").all()) await box.check();
  const close = main.locator("button[type=submit]").last();
  await camera.shot("bkp-handover-c", [close]);
  await close.click();
  await left();
  await camera.go(`/sales/${id}?tab=handover`);
});
