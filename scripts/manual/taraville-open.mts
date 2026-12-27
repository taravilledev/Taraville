// @ts-expect-error Node runs this script directly.
import { Camera, signInExecutive, sql } from "./capture.mts";
// @ts-expect-error Node runs this script directly.
import { freePlot, latestSale, newLead, openTask, send } from "./taraville-story.mts";

// Taraville manual, "เปิดโครงการและเลือกแปลง". Page: manual/src/content/docs/taraville/open.md
// Runs after taraville-setup.mts. Leaves the sample customer's draft sale for taraville-booking.mts.
const rpc = await signInExecutive();
const lead = await newLead(rpc, "มานี");
const { code } = await freePlot(rpc);

await (await Camera.open()).run(async camera => {
  const { page } = camera;
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const main = page.locator("main");

  await camera.go(`/leads/${lead}`);
  await camera.shot("taraville-open-a", [main.getByRole("link", { name: "เปิดโครงการ", exact: true }).first()]);

  await camera.go(`/sales/new?lead=${lead}`);
  await button(code).click();
  await camera.shot("taraville-open-b", [button("เปิดโครงการด้วยแปลงนี้")]);
  await send(camera, "เปิดโครงการด้วยแปลงนี้");
  const sale = latestSale("มานี");

  await camera.go(`/sales/${sale}`);
  await camera.shot("taraville-open-c", [page.getByRole("region", { name: "งานถัดไป" }), page.getByRole("navigation", { name: "ขั้นของโครงการ" }), button("จัดการโครงการ")]);

  await openTask(camera, sale, "edit-case");
  const input = (name: string) => page.getByLabel(name, { exact: true });
  await input("บ้านเลขที่").fill("12");
  await input("หมู่ที่").fill("3");
  await input("ตำบล/แขวง").fill("ตัวอย่าง");
  await input("อำเภอ/เขต").fill("ตัวอย่าง");
  await input("จังหวัด").fill("ตัวอย่าง");
  await camera.shot("taraville-open-d", [input("ราคาขาย (บาท)"), button("บันทึกข้อมูลการขาย")], 1900);
  await send(camera, "บันทึกข้อมูลการขาย");
});
console.log(sql(`select status from private.sales_cases where id='${latestSale("มานี")}'`));
