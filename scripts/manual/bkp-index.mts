// @ts-expect-error Node runs this script directly.
import { Camera } from "./capture.mts";
// @ts-expect-error Node runs this script directly.
import { bkpCase, user } from "./bkp-story.mts";

// BKP manual, "ภาพรวม": where the next step shows, and the documents of a project. Page: manual/src/content/docs/bkp/index.md
const { id } = await bkpCase("signed");

await (await Camera.open(user)).run(async camera => {
  const main = camera.page.locator("main").last();
  await camera.go(`/sales/${id}?tab=overview`);
  await camera.shot("bkp-index-a", [main.locator('a[href*="task=issue-invoice"]').first(), main.getByRole("link", { name: /รับชำระ/ }).first(), main.getByRole("link", { name: /เอกสาร/ }).first()]);
  await camera.go(`/sales/${id}?tab=documents`);
  await camera.shot("bkp-index-b", [main.getByRole("button", { name: "เปิดอ่าน" }).first(), main.locator("select").first()], 1500);
});
