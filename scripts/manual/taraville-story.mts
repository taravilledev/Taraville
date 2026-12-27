import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
// @ts-expect-error Node runs this script directly.
import { signInExecutive, sql, type Camera } from "./capture.mts";

// Shared by the taraville-*.mts scripts: the sample development, a fresh sample sale and the way to its task pages.
export const developmentName = "หมู่บ้านตัวอย่าง";
export const modelCode = "TV-01";

type Rpc = (name: string, input: Record<string, unknown>) => Promise<{ version: number; document_id: string }>;

/** A sample sales person: a Lead's owner cannot be an executive. */
async function seller() {
  const name = `${process.env.MANUAL_USER ?? "admin"}.sales`;
  await signInExecutive(name, "พนักงานขาย (ตัวอย่าง)");
  const id = sql(`select id from auth.users where email='${name}@staff.taraville.invalid'`);
  sql(`update public.staff set role='sale' where id='${id}'`);
  return id;
}

/** A new Taraville Lead of its own, as รับลูกค้า saves one. */
export async function newLead(rpc: Rpc, firstName: string) {
  const owner = await seller();
  const version = sql("select private.walkin_privacy_notice('TARAVILLE')->>'version'");
  await rpc("walkin_create_lead_with_privacy", { p_request_id: randomUUID(), p_brand: "TARAVILLE",
    p_contact: { name_title: "คุณ", first_name: firstName, last_name: "ตัวอย่าง", phone: "0000000000", line_id: "" },
    p_survey: { sales_staff: "พนักงานขาย (ตัวอย่าง)" }, p_owner: owner, p_notice_version: version, p_notice_presented: true, p_followup_requested: true, p_survey_consent: true });
  return sql(`select id from public.leads where brand='TARAVILLE' and first_name='${firstName}' order by created_at desc limit 1`);
}

export const developmentId = () => {
  const id = sql(`select id from private.sales_developments where name='${developmentName}' order by created_at limit 1`);
  assert.ok(id, "run taraville-setup.mts first");
  return id;
};

export async function addPlot(rpc: Rpc, code: string, price = "200000000") {
  const model = sql(`select id from private.sales_house_models where brand='TARAVILLE' and code='${modelCode}'`);
  await rpc("sales_save_unit", { p_id: null, p_expected_version: null, p_development_id: developmentId(), p_code: code,
    p_details: { model: modelCode, land_area: "50", usable_area: "120", house_no: "99/1", moo: "1", deed_no: "0000" },
    p_list_price_cents: price, p_is_active: true, p_house_model_id: model || null, p_request_id: randomUUID(), p_is_finished: false });
  return sql(`select id from private.sales_units where development_id='${developmentId()}' and code='${code}'`);
}

/** A plot nobody holds; a new one when the development has none left. */
export async function freePlot(rpc: Rpc) {
  const free = sql(`select u.code from private.sales_units u where u.development_id='${developmentId()}' and u.is_active
    and not exists(select 1 from private.sales_cases c where c.unit_id=u.id) order by u.code limit 1`);
  const code = free || `A${Number(sql(`select count(*) from private.sales_units where development_id='${developmentId()}'`)) + 1}`;
  const id = free ? sql(`select id from private.sales_units where development_id='${developmentId()}' and code='${code}'`) : await addPlot(rpc, code);
  return { id, code };
}

/** The sample sale of this customer that the earlier scripts left. */
export function latestSale(firstName: string) {
  const id = sql(`select c.id from private.sales_cases c join public.leads l on l.id=c.lead_id where l.brand='TARAVILLE' and l.first_name='${firstName}' order by c.created_at desc limit 1`);
  assert.ok(id, `no sale of ${firstName}: run taraville-open.mts first`);
  return id;
}

/** A write on the sale through the same RPC its screen uses, at the version it has now. */
export const onSale = async (rpc: Rpc, sale: string, name: string, input: Record<string, unknown>) =>
  rpc(name, { p_case_id: sale, p_version: Number((await rpc("sales_case_detail", { p_case_id: sale })).version), p_request_id: randomUUID(), ...input });

/** Opens a task page and waits until React runs its forms: text typed before that is lost. */
export async function openTask(camera: Camera, sale: string, task: string) {
  await camera.go(`/sales/${sale}?task=${task}`);
  await camera.page.waitForFunction(() => [...document.querySelectorAll("main form")].every(form => Object.keys(form).some(key => key.startsWith("__reactProps"))));
}

/** Presses the button that sends a task and waits for the page it leads to. */
export async function send(camera: Camera, name: string) {
  const before = camera.page.url();
  await camera.page.getByRole("button", { name, exact: true }).click();
  await camera.page.waitForURL(url => url.href !== before);
  await camera.page.waitForLoadState("networkidle");
}

/** Printing opens the browser's own dialog, which no script can close. */
export const stubPrint = (camera: Camera) => camera.page.addInitScript(() => { window.print = () => {}; });
