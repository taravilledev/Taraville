import { createHash, randomBytes, randomUUID } from "node:crypto";
// @ts-expect-error Node runs this script directly.
import { Camera, signInExecutive, sql } from "./capture.mts";

// Website manual, "เรื่องจากเว็บไซต์": the inbox, taking an enquiry, turning it into a Lead. Page: manual/src/content/docs/website/enquiries.md
// The public form is off without its server secrets, so the sample enquiries go through its RPC with a throw-away gate row.
const executive = process.env.MANUAL_USER ?? "admin";
const rpc = await signInExecutive(executive);
const notice = sql("select public.web_privacy_notice_current('BAAN_KUNAPAP')->>'version'");
const people = [["สมปอง ตัวอย่าง", "อยากได้บ้านชั้นเดียว (ข้อความตัวอย่าง)"], ["วิไล ตัวอย่าง", "ขอให้ติดต่อกลับช่วงบ่าย (ข้อความตัวอย่าง)"]];
// The form takes three per phone number a day: drop what an earlier run of this script left.
sql(`delete from private.web_enquiries where full_name in (${people.map(([name]) => `'${name}'`).join(",")})`);
// The pages of the two companies are taken at the same time. Their Leads go back in the order of the menu, Taraville last: the newest one is shown next to an enquiry.
sql(`update public.leads l set created_at = now() - interval '1 second' * (select count(*) from public.leads n where n.brand = 'TARAVILLE' and n.created_at > l.created_at) where l.brand = 'TARAVILLE'`);
const gate = `manual-gate-${randomUUID()}`;
const hash = createHash("sha256").update(gate).digest("hex");
sql(`insert into private.web_enquiry_gate(hash) values ('${hash}')`);
try {
  for (const [name, message] of people) await rpc("web_submit_enquiry", {
    p_gate: gate, p_brand: "BAAN_KUNAPAP", p_full_name: name, p_phone: "0000000000", p_line_id: "", p_model_code: "",
    p_message: message, p_notice_version: notice, p_ip_hash: randomBytes(32).toString("hex"), p_request_id: randomUUID(),
  });
} finally {
  sql(`delete from private.web_enquiry_gate where hash='${hash}'`);
}

await (await Camera.open(executive)).run(async camera => {
  const { page } = camera;
  const main = page.locator("main");
  const card = page.getByTestId("enquiry-card");
  const button = (name: string) => card.getByRole("button", { name, exact: true });

  await camera.go("/walkin/enquiries");
  await main.getByRole("link", { name: /สมปอง ตัวอย่าง/ }).click();
  await card.getByRole("heading", { name: "สมปอง ตัวอย่าง" }).waitFor();
  await camera.shot("website-enquiries-a", [page.locator("[data-slot=app-shell] > aside").getByRole("link", { name: /เรื่องจากเว็บไซต์/ }),
    page.getByRole("navigation", { name: "กรองเรื่อง" }), button("รับเรื่องนี้")], 900);

  await button("รับเรื่องนี้").click();
  await button("รับเรื่องนี้").waitFor({ state: "detached" });
  await card.locator("button:enabled", { hasText: "สร้างเป็น Lead" }).waitFor();
  await camera.shot("website-enquiries-b", [button("สร้างเป็น Lead"), button("ปิดเป็นเรื่องซ้ำ"), button("ลบ (ไม่ใช่ลูกค้า/สแปม)")], 900);

  await button("สร้างเป็น Lead").click();
  const dialog = page.locator("dialog[open]");
  const owner = dialog.locator("[name=owner_id]");
  await owner.waitFor();
  await camera.shot("website-enquiries-c", [dialog.locator("[name=first_name]"), dialog.locator("[name=phone]"), owner,
    dialog.getByRole("button", { name: "สร้างเป็น Lead", exact: true })], 1100);
  // Nothing is converted: the dialog stays open and the run ends.
});
