// @ts-expect-error Node runs this script directly.
import { Camera, samplePhoto, signInExecutive, sql } from "./capture.mts";

// Website manual, "หน้าเว็บของแบบบ้าน": status, text, pictures, and what they become on the public page. Page: manual/src/content/docs/website/models.md
// Runs after website-index.mts. Publishes the sample House Model; a rerun replaces its pictures.
const executive = process.env.MANUAL_USER ?? "admin";
await signInExecutive(executive);
const model = sql("select id from private.sales_house_models where code='BKP-WEB'");

await (await Camera.open(executive)).run(async camera => {
  const { page } = camera;
  const drawer = page.locator("dialog[open]");
  const field = (name: string) => drawer.getByLabel(name, { exact: true });
  const radio = (name: string) => drawer.getByRole("radio", { name, exact: true });
  const save = drawer.getByRole("button", { name: "บันทึกหน้าเว็บ" });

  await camera.go(`/sales/settings/catalog?view=models&q=BKP-WEB&drawer=model-web-${model}`);
  const remove = drawer.getByRole("button", { name: /^เอารูปที่ .* ออก$/ });
  while (await remove.count()) await remove.first().click();
  await radio("เผยแพร่").check();
  await field("ราคาเริ่มต้น (บาท)").fill("1500000");
  await field("คำโปรย").fill("บ้านชั้นเดียว 3 ห้องนอน (ข้อความตัวอย่าง)");
  await field("คำบรรยาย").fill("ข้อความบรรยายแบบบ้านตัวอย่าง สำหรับคู่มือ");
  await field("จุดเด่น (บรรทัดละ 1 ข้อ ไม่เกิน 20 ข้อ)").fill("จุดเด่นตัวอย่างข้อที่หนึ่ง\nจุดเด่นตัวอย่างข้อที่สอง");
  await camera.shot("website-models-a", [drawer.getByRole("group", { name: "สถานะบนเว็บ" }),
    [field("ราคาเริ่มต้น (บาท)"), field("จุดเด่น (บรรทัดละ 1 ข้อ ไม่เกิน 20 ข้อ)")]], 1000);

  await field("เพิ่มรูป (JPG / PNG / WebP ไม่เกิน 5 MB ต่อรูป)").setInputFiles([
    { name: "house.png", mimeType: "image/png", buffer: await samplePhoto("รูปบ้านตัวอย่าง") },
    { name: "plan.png", mimeType: "image/png", buffer: await samplePhoto("แปลนตัวอย่าง") },
  ]);
  await drawer.getByRole("button", { name: "เอารูปที่ 2 ออก" }).waitFor();
  await drawer.getByLabel("ประเภท").nth(1).selectOption("plan");
  await drawer.getByLabel("ชั้น").fill("1");
  await save.scrollIntoViewIfNeeded();
  await camera.shot("website-models-b", [drawer.getByLabel("ประเภท").nth(1),
    drawer.getByRole("button", { name: "เลื่อนรูปที่ 2 ขึ้น" }), save], 1000);
  await Promise.all([page.waitForResponse(response => response.request().method() === "POST" && response.url().includes("/sales/settings/catalog")), save.click()]);
  await page.waitForLoadState("networkidle"); // the public page is cached: visiting it before the save ends would show the old one

  await camera.go("/bkp/models/bkp-web");
  await page.addStyleTag({ content: "[popover]::backdrop { background: none !important }" }); // the site dims the page behind any popover, and the circles are one
  await camera.shot("website-models-c", [
    page.locator("#model-heading"),
    page.getByText("บ้านชั้นเดียว 3 ห้องนอน (ข้อความตัวอย่าง)").first(),
    page.getByText("ข้อความบรรยายแบบบ้านตัวอย่าง สำหรับคู่มือ").first(),
  ]);
});
