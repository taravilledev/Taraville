import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { localEnvironment } from "../dev-local.mjs";
// @ts-expect-error Node runs this script directly.
import { samplePhoto, signInExecutive, sql } from "./capture.mts";

// The sample BKP project the manual's pictures follow. Not a page script: each bkp-*.mts gets its own fresh project at the step it starts from,
// through the RPCs the screens use. Needs bkp-setup.mts first (company card).
export const user = "manualbkp";
export const customer = "สมหญิง ตัวอย่าง";
const stages = ["open", "details", "design", "designPaid", "quoted", "accepted", "drafted", "locked", "signed", "paid", "handover"] as const;
export type Stage = typeof stages[number];
export const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());
export const in30Days = new Date(Date.parse(today) + 30 * 86400000).toISOString().slice(0, 10);
export const siteAddress = "แปลงตัวอย่าง ตำบลตัวอย่าง อำเภอตัวอย่าง จังหวัดตัวอย่าง";
export const houseAddress = "2 ถนนตัวอย่าง ตำบลตัวอย่าง อำเภอตัวอย่าง จังหวัดตัวอย่าง 00000";
export const schedule = [["งวด 0 — มัดจำวันลงนาม", 1000, null], ["งวด 1 — ฐานรากและพื้น", 3000, 30], ["งวด 2 — โครงหลังคาและผนัง", 3000, 60], ["งวด 3 — ส่งมอบบ้าน", 3000, 100]]
  .map(([label, basis_points, progress_percent]) => ({ label, basis_points, progress_percent, work_description: String(label).split("— ")[1] }));

export async function bkpCase(stage: Stage) {
  const rpc = await signInExecutive(user);
  await signInExecutive("bkpsales", "พนักงานขาย (ตัวอย่าง)");
  sql("update public.staff set role='sale' where id=(select id from auth.users where email='bkpsales@staff.taraville.invalid')");
  const owner = sql("select id from auth.users where email='bkpsales@staff.taraville.invalid'");
  assert.notEqual(sql("select count(*) from private.sales_issuers where brand='BAAN_KUNAPAP'"), "0", "Run bkp-setup.mts first");
  const call = (name: string, input: Record<string, unknown>) => rpc(name, { ...input, p_request_id: randomUUID() });

  const status = JSON.parse(execFileSync("supabase", ["status", "--output", "json"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }));
  const local = localEnvironment(status);
  assert.match(local.NEXT_PUBLIC_SUPABASE_URL, /127\.0\.0\.1/);
  const storage = createClient(local.NEXT_PUBLIC_SUPABASE_URL, local.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } });
  assert.equal((await storage.auth.signInWithPassword({ email: `${user}@staff.taraville.invalid`, password: "LocalOnly-manual-1234" })).error, null);

  const made = await rpc("walkin_create_lead_with_privacy", { p_request_id: randomUUID(), p_brand: "BAAN_KUNAPAP",
    p_contact: { first_name: "สมหญิง", last_name: "ตัวอย่าง", phone: "0000000000" }, p_survey: {}, p_owner: owner,
    p_notice_version: "walkin-live-2026-10-30.1", p_notice_presented: true, p_followup_requested: true, p_survey_consent: false });
  const lead: { id: string; version: number } = Array.isArray(made) ? made[0] : made;
  if (stage === "open" && process.env.LEAD_ONLY) return { id: "", leadId: lead.id, rpc, call };
  const opened = await call("walkin_open_project", { p_lead_id: lead.id, p_expected_version: lead.version });
  const project = Array.isArray(opened) ? opened[0] : opened;
  const job = await call("sales_create_case", { p_lead_id: lead.id, p_project_id: project.id, p_unit_id: null, p_customer_id: null });
  const id: string = (Array.isArray(job) ? job[0] : job).id;
  const detail = () => rpc("sales_case_detail", { p_case_id: id });
  const version = async () => (await detail()).version;
  const agreement = () => rpc("sales_agreement_detail", { p_case_id: id });
  const proof = async (category: string) => {
    const path = `${id}/${category}/${randomUUID()}.png`;
    assert.equal((await storage.storage.from("sales-evidence").upload(path, await samplePhoto("หลักฐานตัวอย่าง"), { contentType: "image/png" })).error, null);
    return path;
  };
  const result = { id, leadId: lead.id, rpc, call, detail, version, agreement, proof };
  const reached = (at: Stage) => stages.indexOf(stage) >= stages.indexOf(at);
  if (!reached("details")) return result;

  const sale = await detail();
  await call("sales_save_case", { p_case_id: id, p_expected_version: sale.version, p_input: {
    customer_snapshot: { ...sale.customer_snapshot, address: houseAddress }, details: { ...sale.details, site_address: siteAddress },
    list_price_cents: null, promotion_price_cents: null, discount_cents: "0" } });
  await call("sales_save_house_brief", { p_case_id: id, p_version: await version(), p_house_model_id: null,
    p_brief: { model: "บ้านตัวอย่าง 120", stories: "1", bedrooms: "3", bathrooms: "2", kitchens: "1", living_rooms: "1", usable_area: "120" } });
  if (!reached("design")) return result;

  await call("sales_save_design_plan", { p_case_id: id, p_version: await version(), p_input: { tier: "under150", usable_area: "120", note: "" } });
  if (!reached("designPaid")) return result;

  const pay = async (prepared: { payment_request_id: string }) => call("sales_confirm_payment", { p_payment_request_id: prepared.payment_request_id, p_version: await version(), p_funds_confirmed: true });
  const money = async (description: string) => ({ method: "transfer", paid_date: today, payer_name: customer, description, proof_path: await proof("payment") });
  for (let position = 1; position <= 3; position++) {
    const invoice = await call("sales_issue_design_invoice", { p_case_id: id, p_position: position, p_version: await version(), p_due_date: today });
    await pay(await call("sales_prepare_design_payment", { p_invoice_id: invoice.invoice_id, p_version: await version(), p_input: await money(`ค่าออกแบบงวดที่ ${position}`) }));
  }
  if (!reached("quoted")) return result;

  const quote = await call("sales_issue_quotation", { p_case_id: id, p_version: await version(), p_input: {
    house: { model: "บ้านตัวอย่าง 120", stories: "1", bedrooms: "3", bathrooms: "2", kitchens: "1", usable_area: "120" }, total_cents: "100000000",
    spec_rows: [{ item: "โครงสร้าง", detail: "คอนกรีตเสริมเหล็กตามแบบ", note: "" }], exclusions: ["ไม่รวมรั้วบ้าน"], description: "รับสร้างบ้านตัวอย่าง 120",
    paper: { schema_version: 1, customer_name: customer, customer_phone: "0000000000", customer_address: houseAddress, site_address: siteAddress,
      salesperson: "พนักงานขาย (ตัวอย่าง)", manager: "ผู้บริหาร (ตัวอย่าง)", work_type: "รับสร้างบ้าน", document_date: today, footnote: "" } } });
  if (!reached("accepted")) return result;

  await call("sales_accept_quotation", { p_document_id: quote.document_id, p_version: await version(), p_evidence_path: await proof("agreement") });
  if (!reached("drafted")) return result;

  const draft = await call("sales_save_contract_draft", { p_case_id: id, p_version: await version(), p_quotation_id: quote.document_id, p_document_id: null, p_document_version: null,
    p_input: { start_date: today, schedule, contract_paper: { schema_version: 1, signing_place: "สำนักงานตัวอย่าง", signing_date: today, employer_address: houseAddress, employer_national_id: "",
      contractor_name: "บริษัท บ้านคุณภาพตัวอย่าง จำกัด", contractor_address: "1 ถนนตัวอย่าง จังหวัดตัวอย่าง", contractor_representative: "ผู้ลงนาม ตัวอย่าง", contractor_national_id: "",
      witness_1: "", witness_2: "", duration_days: "180", extra_clauses: ["ข้อตกลงตัวอย่างของโครงการนี้"], conditions: "", notes: "" } } });
  if (!reached("locked")) return result;

  const saved = (await agreement()).documents.find((doc: { id: string }) => doc.id === draft.document_id);
  await call("sales_lock_contract", { p_document_id: saved.id, p_version: await version(), p_document_version: saved.version });
  if (!reached("signed")) return result;

  await call("sales_sign_contract", { p_document_id: saved.id, p_version: await version(), p_evidence_path: await proof("agreement") });
  if (!reached("paid")) return result;

  for (const row of (await agreement()).instalments.filter((item: { is_active: boolean }) => item.is_active)) {
    if (row.needs_acceptance) await call("sales_record_acceptance_dated", { p_acceptance_date: today, p_instalment_id: row.id, p_version: await version(), p_inspected: true, p_customer_accepted: true, p_evidence_path: await proof("acceptance"), p_note: "ตรวจงานตัวอย่าง ผ่าน" });
    const invoice = await call("sales_issue_invoice", { p_instalment_id: row.id, p_version: await version(), p_due_date: row.needs_acceptance ? in30Days : today });
    await pay(await call("sales_prepare_payment", { p_case_id: id, p_version: await version(),
      p_input: { kind: "instalment", invoice_id: invoice.invoice_id, amount_cents: row.net_cents, ...await money(row.label) } }));
  }
  if (!reached("handover")) return result;

  await call("sales_record_handover", { p_case_id: id, p_version: await version(), p_transfer_date: null, p_handover_date: today });
  return result;
}

/** For trying a stage by hand: node scripts/manual/bkp-story.mts signed */
if (process.argv[1]?.endsWith("bkp-story.mts") && process.argv[2]) console.log((await bkpCase(process.argv[2] as Stage)).id);
