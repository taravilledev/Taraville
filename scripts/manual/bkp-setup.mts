// @ts-expect-error Node runs this script directly.
import { Camera, signInExecutive, sql } from "./capture.mts";

// BKP manual, "ตั้งค่าก่อนเริ่ม": the company card and one house model. Page: manual/src/content/docs/bkp/setup.md
// Both are shared with the later pages: created when missing, left as they are when there.
await signInExecutive("manualbkp");

await (await Camera.open("manualbkp")).run(async camera => {
  const { page } = camera;
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const dialog = page.locator("dialog[open], [role=dialog]").last();
  const hasCard = sql("select count(*) from private.sales_issuers where brand='BAAN_KUNAPAP'") !== "0";

  await camera.go("/sales/settings/issuers?brand=BAAN_KUNAPAP");
  await camera.shot("bkp-setup-a", [page.locator("main").getByRole("link", { name: "บริษัทผู้ออกเอกสาร", exact: true }).last(), button("แก้ไขข้อมูลบริษัท")]);
  await button("แก้ไขข้อมูลบริษัท").click();
  if (!hasCard) {
    await page.locator("[name=legal_name]").fill("บริษัท บ้านคุณภาพตัวอย่าง จำกัด");
    await page.locator("[name=tax_id]").fill("0000000000000");
    await page.locator("[name=address]").fill("1 ถนนตัวอย่าง ตำบลตัวอย่าง อำเภอตัวอย่าง จังหวัดตัวอย่าง 00000");
    await page.locator("[name=contact]").fill("โทร 0000000000");
    await page.locator("[name=signer_name]").fill("ผู้ลงนาม ตัวอย่าง");
  }
  await camera.shot("bkp-setup-b", [[page.locator("[name=legal_name]"), page.locator("[name=signer_name]")], button("บันทึกข้อมูลบริษัท")], 900);
  if (!hasCard) {
    await button("บันทึกข้อมูลบริษัท").click();
    await page.getByText("บริษัท บ้านคุณภาพตัวอย่าง จำกัด").first().waitFor();
  }

  const hasModel = sql("select count(*) from private.sales_house_models where code='BKP-SAMPLE'") !== "0";
  await camera.go("/sales/settings/catalog?view=models");
  await button("เพิ่มแบบบ้าน").click();
  await dialog.getByRole("radio", { name: "บ้านคุณภาพ" }).check();
  if (!hasModel) {
    await page.locator("[name=code]").fill("BKP-SAMPLE");
    await page.locator("[name=name]").fill("บ้านตัวอย่าง 120");
    for (const [name, value] of [["storeys", "1"], ["bedrooms", "3"], ["bathrooms", "2"], ["parking", "1"], ["usable_area_m2", "120"]]) await page.locator(`[name=${name}]`).fill(value);
  }
  await camera.shot("bkp-setup-c", [[dialog.getByRole("radio", { name: "บ้านคุณภาพ" }), dialog.getByText("บ้านคุณภาพ", { exact: true }), dialog.getByText("ธาราวิลล์", { exact: true })], dialog.getByRole("button", { name: "เพิ่มแบบบ้าน", exact: true })], 1200);
  if (!hasModel) {
    await dialog.getByRole("button", { name: "เพิ่มแบบบ้าน", exact: true }).click();
    await page.getByText("บ้านตัวอย่าง 120").first().waitFor();
  }
});
