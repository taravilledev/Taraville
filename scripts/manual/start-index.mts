// @ts-expect-error Node runs this script directly.
import { Camera, signInExecutive, sql } from "./capture.mts";

// Start manual, "เริ่มใช้งาน": sign in, the menu of an Executive and of Staff, the password screen. Page: manual/src/content/docs/start/index.md
// Creates the Staff account the later start scripts use.
const executive = process.env.MANUAL_USER ?? "admin";
await signInExecutive(executive);
await signInExecutive("manualstartstaff", "พนักงานต้อนรับ (ตัวอย่าง)");
sql("update public.staff set role='sale' where full_name='พนักงานต้อนรับ (ตัวอย่าง)'");

await (await Camera.open(executive)).run(async camera => {
  const { page } = camera;
  await camera.go("/dashboard");
  await camera.shot("start-index-b", [
    [page.locator("[data-slot=app-shell] > aside").getByRole("link", { name: "รับลูกค้า" }), page.getByRole("button", { name: "บันทึกงานอื่น" })],
    page.getByRole("button", { name: /^บัญชีของฉัน/ }),
  ]);

  await camera.go("/account/password");
  await page.locator("#current_password").waitFor();
  await camera.shot("start-index-d", [[page.locator("#current_password"), page.locator("#confirm_password")], page.getByRole("button", { name: "ยืนยันเปลี่ยนรหัสผ่าน" })], 900);

  await page.context().clearCookies();
  await camera.go("/login");
  await camera.shot("start-index-a", [[page.getByLabel("ชื่อผู้ใช้"), page.locator("#password")], page.getByRole("button", { name: "เข้าสู่ระบบ" }), page.getByRole("link", { name: "ลืมรหัสผ่าน" })]);
});

await (await Camera.open("manualstartstaff")).run(async camera => {
  await camera.go("/dashboard");
  await camera.shot("start-index-c", [camera.menu("รายงาน Lead")]);
});
