import { z } from "zod";

const text = (max: number) => z.string().trim().max(max);
const nationalId = z.string().regex(/^(?:\d{13})?$/);
export const contractPaperSchema = z.object({
  schema_version: z.literal(1), signing_place: text(2000), signing_date: z.union([z.literal(""), z.iso.date()]),
  employer_address: text(2000), employer_national_id: nationalId,
  contractor_name: text(300), contractor_address: text(3000), contractor_representative: text(200),
  contractor_national_id: nationalId, witness_1: text(200), witness_2: text(200),
  duration_days: z.string().regex(/^(?:[1-9]\d{0,3})?$/), extra_clauses: text(3000).min(1).array().max(50),
  conditions: text(10000), notes: text(10000),
  payment_due_days: z.literal(30).optional(),
}).strict();
export type ContractPaper = z.infer<typeof contractPaperSchema>;
export const emptyContractPaper: ContractPaper = { schema_version: 1, signing_place: "", signing_date: "", employer_address: "", employer_national_id: "",
  contractor_name: "", contractor_address: "", contractor_representative: "", contractor_national_id: "", witness_1: "", witness_2: "", duration_days: "", extra_clauses: [], conditions: "", notes: "" };
export function contractEndDate(start: string, days: string) {
  if (!z.iso.date().safeParse(start).success || !/^[1-9]\d{0,3}$/.test(days)) return "";
  const date = new Date(start + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + Number(days) - 1);
  return date.toISOString().slice(0, 10);
}
export const pendingClause = "ข้อสัญญาเพิ่มเติมที่รอตรวจต้นฉบับ";
export const missingClause = "ข้อสัญญาอย่างน้อย 1 ข้อ";
/** What a contract still needs before it can be locked, in the order it is printed. */
export function missingPaperFields(paper: ContractPaper, allowPendingText = false): { field: keyof ContractPaper; label: string }[] {
  const required = { signing_place: "สถานที่ทำสัญญา", signing_date: "วันทำสัญญา", employer_address: "ที่อยู่ผู้ว่าจ้าง",
    contractor_name: "ชื่อผู้รับจ้าง", contractor_address: "ที่อยู่ผู้รับจ้าง", contractor_representative: "ผู้แทนบริษัท", duration_days: "จำนวนวันก่อสร้าง" };
  const clause = (label: string) => ({ field: "extra_clauses" as const, label });
  return [...Object.entries(required).map(([field, label]) => ({ field: field as keyof ContractPaper, label })).filter(({ field }) => !paper[field]),
    ...(!allowPendingText && paper.extra_clauses.some(text => text.includes("รอตรวจต้นฉบับ")) ? [clause(pendingClause)] : []),
    ...(paper.extra_clauses.some(text => text.trim()) ? [] : [clause(missingClause)])];
}
export const contractPaperMissing = (paper: ContractPaper, allowPendingText = false) => missingPaperFields(paper, allowPendingText).map(({ label }) => label);
export const contractAddendumSchema = z.object({ date: z.iso.date(), extra_clauses: text(3000).min(1).array().max(50), conditions: text(10000), notes: text(10000) }).strict()
  .refine(value => value.extra_clauses.length > 0 || !!value.conditions || !!value.notes, "กรอกข้อตกลงเพิ่มเติมอย่างน้อยหนึ่งส่วน");
/** Text that was printed and waits for its signed copy. */
export const keptAddendumSchema = z.object({ input: contractAddendumSchema, version: z.number().int().positive(), updated_at: z.string() }).nullable();
export type KeptAddendum = z.infer<typeof keptAddendumSchema>;
