// @ts-expect-error Node runs this script directly.
import { Camera, samplePhoto } from "./capture.mts";
// @ts-expect-error Node runs this script directly.
import { bkpCase, today, user } from "./bkp-story.mts";

// BKP manual, "สัญญา": draft on the paper, lock, sign. Page: manual/src/content/docs/bkp/contract.md
const { id } = await bkpCase("accepted");

await (await Camera.open(user)).run(async camera => {
  const { page } = camera;
  const main = page.locator("main").last();
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const field = (name: string) => page.getByRole("textbox", { name, exact: true });
  const saved = () => page.waitForURL(url => !url.search.includes("task="), { timeout: 30000 });
  const taskLink = async (task: string) => (await main.locator(`a[href*="task=${task}"]`).first().getAttribute("href"))!;

  await camera.go(`/sales/${id}?task=prepare-contract`);
  await field("สถานที่ทำสัญญา").fill("สำนักงานตัวอย่าง");
  await page.getByLabel("วันทำสัญญา", { exact: true }).first().fill(today);
  await field("ผู้แทนบริษัท").fill("ผู้ลงนาม ตัวอย่าง");
  await field("ระยะเวลาก่อสร้าง (วัน)").fill("180");
  await button("เพิ่มข้อสัญญา").click();
  await page.locator("main textarea:focus, main textarea[aria-label*=ข้อ]").last().fill("ข้อตกลงตัวอย่างของโครงการนี้");
  await camera.shot("bkp-contract-a", [field("สถานที่ทำสัญญา"), button("บันทึกร่างสัญญา")], 1300);
  await button("บันทึกร่างสัญญา").click();
  await saved();

  await camera.go(`/sales/${id}?tab=contract`);
  await camera.go(await taskLink("lock-contract"));
  await main.locator("input[name=confirmed]").check();
  await camera.shot("bkp-contract-b", [main.locator("input[name=confirmed]"), button("ล็อกและออกเลขสัญญา")], 1600);
  await button("ล็อกและออกเลขสัญญา").click();
  await saved();

  await camera.go(`/sales/${id}?tab=contract`);
  await camera.shot("bkp-contract-c", [main.getByRole("link", { name: "ดูสัญญาฉบับนี้" }), main.getByRole("button", { name: "กลับไปแก้ร่าง" }), main.getByRole("button", { name: "บันทึกลงนามสัญญา" }).first()], 1300);
  await main.getByRole("button", { name: "บันทึกลงนามสัญญา" }).first().click();
  const dialog = page.locator("dialog[open]").last();
  await dialog.locator("input[type=file]").setInputFiles({ name: "contract.png", mimeType: "image/png", buffer: await samplePhoto("สัญญาที่ลงนามแล้ว (ตัวอย่าง)") });
  const upload = dialog.getByRole("button", { name: "2. อัปโหลดไฟล์ที่เลือก" });
  const sign = dialog.getByRole("button", { name: "บันทึกลงนามสัญญาฉบับนี้" });
  await camera.shot("bkp-contract-d", [dialog.locator("input[type=file]"), upload, dialog.locator("[name=confirmed]"), sign], 900);
  await upload.click();
  await dialog.getByText(/อัปโหลดสำเร็จ/).first().waitFor({ timeout: 30000 });
  await dialog.locator("[name=confirmed]").check();
  await sign.click();
  await page.waitForFunction(() => !document.querySelector("dialog[open]"), undefined, { timeout: 30000 });

  await camera.go(`/sales/${id}?tab=contract`);
  await camera.go(await taskLink("contract-addendum"));
  await page.locator("[name=clause]").first().fill("ลูกค้าเลือกสีกระเบื้องตามตัวอย่างที่แนบ");
  await camera.shot("bkp-contract-e", [page.locator("[name=clause]").first(), button("พิมพ์ให้ลงนาม")], 1600);
});
