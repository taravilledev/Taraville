// @ts-expect-error Node runs this script directly.
import { Camera, signInExecutive, sql } from "./capture.mts";
// @ts-expect-error Node runs this script directly.
import { addPlot, developmentName, modelCode } from "./taraville-story.mts";

// Taraville manual, "ตั้งค่าก่อนเริ่ม". Page: manual/src/content/docs/taraville/setup.md
// Every later taraville script needs the company, the clauses, the development, the house model and the plots made here.
const rpc = await signInExecutive();

await (await Camera.open()).run(async camera => {
  const { page } = camera;
  const button = (name: string | RegExp) => page.getByRole("button", { name, exact: true });
  const input = (name: string) => page.getByLabel(name, { exact: true });
  const dialog = page.getByRole("dialog");
  const field = (name: string) => dialog.getByLabel(name, { exact: true }); // closed drawers keep their fields on the page
  const saved = () => dialog.waitFor({ state: "hidden" });

  await camera.go("/sales/settings/issuers?brand=TARAVILLE");
  await button("แก้ไขข้อมูลบริษัท").click();
  await input("ชื่อนิติบุคคล / ผู้ออกเอกสาร").fill("บริษัท ธาราวิลล์ ตัวอย่าง จำกัด");
  await input("เลขประจำตัวผู้เสียภาษี").fill("0000000000000");
  await input("ที่อยู่").fill("99 หมู่ 1 ตำบลตัวอย่าง อำเภอตัวอย่าง จังหวัดตัวอย่าง 00000");
  await input("ข้อมูลติดต่อ").fill("โทร 0000000000");
  await input("ผู้มีอำนาจลงนาม (พิมพ์ในสัญญาจอง)").fill("นายลงนาม ตัวอย่าง");
  await camera.shot("taraville-setup-a", [button("บันทึกข้อมูลบริษัท")], 1100);
  await button("บันทึกข้อมูลบริษัท").click();
  await saved();

  await camera.go("/sales/settings/issuers/contract?brand=TARAVILLE");
  await camera.shot("taraville-setup-b", [button("บันทึกข้อความสัญญา")], 800);
  await button("บันทึกข้อความสัญญา").click();
  await page.waitForURL(url => !url.pathname.endsWith("/contract"));

  await camera.go("/sales/settings/catalog?view=models");
  if (!sql(`select 1 from private.sales_house_models where brand='TARAVILLE' and code='${modelCode}'`)) {
    await button("เพิ่มแบบบ้าน").click();
    await dialog.getByRole("radio", { name: "ธาราวิลล์" }).check();
    await field("รหัสแบบบ้าน").fill(modelCode);
    await field("ชื่อแบบบ้าน").fill("บ้านเดี่ยวตัวอย่าง");
    await field("จำนวนชั้น").fill("2");
    await field("ห้องนอน").fill("3");
    await field("ห้องน้ำ").fill("2");
    await field("พื้นที่ใช้สอย (ตร.ม.)").fill("120");
    await dialog.getByRole("button", { name: "เพิ่มแบบบ้าน" }).click();
    await saved();
  }

  await camera.go("/sales/settings/catalog");
  if (!sql(`select 1 from private.sales_developments where name='${developmentName}'`)) {
    await button("เพิ่มโครงการ").click();
    await field("ชื่อโครงการ").fill(developmentName);
    await field("ที่ตั้งโครงการ").fill("ถนนตัวอย่าง จังหวัดตัวอย่าง");
    await field("ถนน").fill("ตัวอย่าง");
    await field("ตำบล/แขวง").fill("ตัวอย่าง");
    await field("อำเภอ/เขต").fill("ตัวอย่าง");
    await field("จังหวัด").fill("ตัวอย่าง");
    await field("ที่ดินเพิ่ม-ลด ตารางวาละ (บาท)").fill("20000");
    await dialog.getByRole("button", { name: "เพิ่มโครงการ" }).click();
    await saved();
    await camera.go("/sales/settings/catalog");
  }
  await camera.shot("taraville-setup-c", [button("เพิ่มโครงการ"), page.getByRole("navigation", { name: "มุมมองข้อมูลกลาง" })]);

  const development = sql(`select id from private.sales_developments where name='${developmentName}' order by created_at limit 1`);
  await camera.go(`/sales/settings/catalog?project=${development}`);
  await button("เพิ่มบ้าน/แปลง").click();
  await field("เลขบ้าน/แปลง").fill("A1");
  const model = field("แบบบ้าน");
  await camera.choose(model, modelCode);
  await field("พื้นที่ใช้สอย (ตร.ม.)").fill("120");
  await field("เนื้อที่ดิน (ตร.ว.)").fill("50");
  await field("ราคาทะเบียน (บาท)").fill("2000000");
  await camera.shot("taraville-setup-d", [field("ราคาทะเบียน (บาท)"), dialog.getByText("บ้านสร้างเสร็จแล้ว (บันทึกวันโอนได้)"), dialog.getByRole("button", { name: "เพิ่มบ้าน/แปลง" })], 1200);
  if (!sql(`select 1 from private.sales_units where development_id='${development}' and code='A1'`)) {
    await dialog.getByRole("button", { name: "เพิ่มบ้าน/แปลง" }).click();
    await saved();
  }
  for (const code of ["A2", "A3", "A4", "A5"]) if (!sql(`select 1 from private.sales_units where development_id='${development}' and code='${code}'`)) await addPlot(rpc, code);
});
