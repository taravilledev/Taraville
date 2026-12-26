import type { z } from "zod";
import type { contractInputSchema } from "./agreement-inputs";
import type { AgreementDetail } from "./agreement-models";
import { emptyContractPaper, missingPaperFields, type ContractPaper } from "./contract-paper";
import { todayInBangkok } from "./date";
import type { SalesCase } from "./models";
import { latestOf, type newerCustomer } from "./paper-customer";
import { installmentAmounts } from "./money";
import type { Problem } from "./quotation-draft";

export type Quotation = AgreementDetail["documents"][number];
export type ContractRow = { id: string; label: string; percent: string; progress: string; work_description: string };
/** A construction contract as it stands on the paper: percentages stay as typed until it is saved. */
export type ContractDraft = { customer: { full_name: string; phone: string; site_address: string }; startDate: string; rows: ContractRow[]; paper: ContractPaper };

/** The quotations a contract may be written from: accepted, with a price. */
export const acceptedQuotations = ({ documents }: AgreementDetail) => documents.filter(({ kind, state, payload }) => kind === "quotation" && state === "accepted"
  && payload.price_set !== false && !!payload.total_cents && BigInt(payload.total_cents) > BigInt(0));

function basisPoints(value: string) {
  if (!/^(?:100|\d{1,2})(?:\.\d{1,2})?$/.test(value)) return 0;
  const [whole, fraction = ""] = value.split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}
const percentText = (points: number) => (points / 100).toFixed(2).replace(/\.?0+$/, "");
const progressText = (value?: number | null) => value == null ? "" : String(value);

/** What a new contract takes from its quotation. */
function quoted(sale: SalesCase, quotation?: Quotation) {
  const paper = quotation?.payload.paper, customer = sale.customer_snapshot, then = quotation?.customer_snapshot;
  return { full_name: latestOf(paper?.customer_name, customer?.full_name, then?.full_name) ?? customer?.full_name ?? sale.customer_name, phone: latestOf(paper?.customer_phone, customer?.phone, then?.phone) ?? customer?.phone ?? "",
    site_address: paper?.site_address ?? String(sale.details?.site_address ?? ""), employer_address: latestOf(paper?.customer_address, customer?.address, then?.address) || customer?.address || "",
    conditions: (quotation?.payload.exclusions ?? []).map((text, index) => `${index + 1}. ${text}`).join("\n") };
}

function startRows(saved?: Quotation["payload"]): ContractRow[] {
  if (saved?.schedule_input?.length) return saved.schedule_input.map((row, index) => ({ id: `saved-${index}`, label: row.label, percent: percentText(row.basis_points),
    progress: progressText(row.progress_percent), work_description: row.work_description ?? "" }));
  if (saved?.schedule?.length && saved.total_cents && BigInt(saved.total_cents) > BigInt(0)) {
    const total = BigInt(saved.total_cents); let remaining = 10000;
    return saved.schedule.map((row, index, schedule) => {
      const points = index === schedule.length - 1 ? remaining : Number((BigInt(row.gross_cents) * BigInt(10000) + total / BigInt(2)) / total);
      remaining -= points;
      return { id: `legacy-${index}`, label: row.label, percent: percentText(points), progress: progressText(row.progress_percent), work_description: row.work_description ?? "" };
    });
  }
  return Array.from({ length: 6 }, (_, index) => ({ id: `initial-${index}`, label: index ? `งวดงาน ${index}` : "เงินมัดจำวันเซ็นสัญญา",
    percent: index ? "18" : "10", progress: index ? String(index * 20) : "", work_description: "" }));
}

/** A saved draft opens as it was saved. A new one starts from its quotation, the customer's record and the company's own details. */
export function startContract(sale: SalesCase, quotation?: Quotation, saved?: Quotation, company: Partial<ContractPaper> = {}): ContractDraft {
  const from = quoted(sale, quotation), customer = { full_name: from.full_name, phone: from.phone, site_address: from.site_address }, idCard = sale.customer_snapshot?.id_card_no?.replace(/\D/g, "") ?? "";
  if (saved) return { startDate: saved.payload.start_date ?? todayInBangkok(), rows: startRows(saved.payload),
    customer: saved.payload.customer ?? { ...customer, full_name: saved.customer_snapshot?.full_name ?? from.full_name, phone: saved.customer_snapshot?.phone ?? from.phone },
    paper: saved.payload.contract_paper ?? { ...emptyContractPaper, ...company, employer_address: saved.customer_snapshot?.address || from.employer_address, conditions: saved.payload.additional_terms ?? "" } };
  return { startDate: todayInBangkok(), rows: startRows(), customer,
    paper: { ...emptyContractPaper, ...company, employer_address: from.employer_address, employer_national_id: idCard.length === 13 ? idCard : "", conditions: from.conditions, payment_due_days: 30 } };
}

/** A saved draft with what was corrected on the customer's record since. */
export function followCustomer(draft: ContractDraft, { full_name, phone, address }: ReturnType<typeof newerCustomer>): ContractDraft {
  return { ...draft, customer: { ...draft.customer, ...(full_name && { full_name }), ...(phone && { phone }) }, paper: { ...draft.paper, ...(address && { employer_address: address }) } };
}

/** Moves a contract to another quotation: what still reads as the old one follows, what was typed stays. A saved draft's conditions are never refilled. */
export function changeQuotation(draft: ContractDraft, sale: SalesCase, from: Quotation | undefined, to: Quotation | undefined, isSaved: boolean): ContractDraft {
  const old = quoted(sale, from), next = quoted(sale, to), { customer, paper } = draft;
  const follow = (current: string, key: keyof typeof old) => current === old[key] ? next[key] : current;
  return { ...draft, customer: { full_name: follow(customer.full_name, "full_name"), phone: follow(customer.phone, "phone"), site_address: follow(customer.site_address, "site_address") },
    paper: { ...paper, employer_address: follow(paper.employer_address, "employer_address"), conditions: isSaved ? paper.conditions : follow(paper.conditions, "conditions") } };
}

export function contractInput({ customer, startDate, rows, paper }: ContractDraft): z.input<typeof contractInputSchema> {
  return { customer, start_date: startDate, contract_paper: { ...paper, extra_clauses: paper.extra_clauses.map(clause => clause.trim()).filter(Boolean) },
    schedule: rows.map((row, index) => ({ label: row.label.trim(), basis_points: basisPoints(row.percent), work_description: row.work_description.trim(),
      progress_percent: index > 0 && /^\d{1,3}$/.test(row.progress) ? Number(row.progress) : null })) };
}
export const percentSum = (rows: ContractRow[]) => rows.reduce((sum, row) => sum + basisPoints(row.percent), 0) / 100;

/** The schedule with its amounts. Until the percentages add up to 100, each row shows its own share of the price and no credit. */
export function contractSchedule(draft: ContractDraft, totalCents: string, creditCents: string) {
  const { schedule } = contractInput(draft), share = (points: number) => (BigInt(totalCents) * BigInt(points) / BigInt(10000)).toString();
  let amounts: ReturnType<typeof installmentAmounts>;
  try { amounts = installmentAmounts(totalCents, schedule.map(row => row.basis_points), creditCents); }
  catch { amounts = schedule.map(row => ({ gross: share(row.basis_points), credit: "0", net: share(row.basis_points) })); }
  return schedule.map((row, position) => ({ ...row, progress_percent: row.progress_percent ?? null, position, needs_acceptance: position > 0,
    gross_cents: amounts[position].gross, credit_cents: amounts[position].credit, net_cents: amounts[position].net }));
}

/** What stops a draft from being saved, in the order of its pages. `id` is the place on the paper. */
export function contractProblems(draft: ContractDraft, totalCents: string, creditCents: string): Problem[] {
  const { customer, paper, rows } = draft, problems: Problem[] = [];
  const stop = (isWrong: boolean, id: string, label: string, why: string) => { if (isWrong) problems.push({ id: `contract-${id}`, label, why }); };
  const isCard = (value: string) => /^(?:\d{13})?$/.test(value);
  stop(!customer.full_name.trim(), "full_name", "ชื่อผู้ว่าจ้าง", "ใส่ชื่อผู้ว่าจ้าง");
  stop(!isCard(paper.employer_national_id), "employer_national_id", "เลขบัตรผู้ว่าจ้าง", "เลขบัตรผู้ว่าจ้างต้องมี 13 หลัก หรือเว้นว่างไว้");
  stop(!customer.phone.trim(), "phone", "เบอร์โทรผู้ว่าจ้าง", "ใส่เบอร์โทรผู้ว่าจ้าง");
  stop(!isCard(paper.contractor_national_id), "contractor_national_id", "เลขบัตรผู้แทน", "เลขบัตรผู้แทนต้องมี 13 หลัก หรือเว้นว่างไว้");
  stop(!customer.site_address.trim(), "site_address", "สถานที่ก่อสร้าง", "ใส่สถานที่ก่อสร้าง");
  stop(!/^(?:[1-9]\d{0,3})?$/.test(paper.duration_days), "duration_days", "จำนวนวันก่อสร้าง", "จำนวนวันก่อสร้างต้องเป็นเลข 1 ถึง 9999");
  let reached = 0;
  rows.forEach((row, at) => {
    const name = at === 0 ? "งวดมัดจำ" : `งวดที่ ${at}`, progress = /^\d{1,3}$/.test(row.progress) ? Number(row.progress) : -1;
    stop(!row.label.trim(), `label-${at}`, `ชื่อ${name}`, `ใส่ชื่อ${name}`);
    if (at > 0) { stop(progress < reached || progress > 100, `progress-${at}`, `ความคืบหน้า${name}`, `ความคืบหน้า${name}ต้องเป็น ${reached} ถึง 100 และไม่น้อยกว่างวดก่อน`); reached = Math.max(reached, progress); }
    stop(!basisPoints(row.percent), `percent-${at}`, `สัดส่วน${name}`, `ใส่สัดส่วน${name}มากกว่า 0 และทศนิยมไม่เกิน 2 ตำแหน่ง`);
  });
  const sum = percentSum(rows);
  stop(sum !== 100 && rows.every(row => basisPoints(row.percent)), `percent-${rows.length - 1}`, "สัดส่วนรวมทุกงวด", `สัดส่วนทุกงวดรวมได้ ${sum}% ต้องรวมเป็น 100%`);
  stop(sum === 100 && BigInt(creditCents) > BigInt(totalCents), `percent-${rows.length - 1}`, "เครดิตค่าออกแบบ", "ค่าออกแบบที่รับแล้วมากกว่าราคาสัญญา ตรวจราคาในใบเสนอราคา");
  stop(paper.conditions.length > 10000, "conditions", "เงื่อนไขแนบท้าย", "เงื่อนไขแนบท้ายยาวเกิน 10,000 ตัวอักษร");
  return problems;
}
/** What a draft may be saved without, but not locked. */
export function blanksBeforeLock({ paper, startDate }: ContractDraft): Omit<Problem, "why">[] {
  const pending = Math.max(0, paper.extra_clauses.findIndex(clause => clause.includes("รอตรวจต้นฉบับ")));
  return [...missingPaperFields(paper).map(({ field, label }) => ({ id: field === "extra_clauses" ? paper.extra_clauses.length ? `contract-clause-${pending}` : "contract-add-clauses" : `contract-${field}`, label })),
    ...(startDate ? [] : [{ id: "contract-start_date", label: "วันเริ่มก่อสร้าง" }])];
}
