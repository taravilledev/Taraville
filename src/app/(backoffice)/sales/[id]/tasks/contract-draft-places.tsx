import type { ReactNode } from "react";
import { flushSync } from "react-dom";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { RemoveButton } from "@/components/ui/icon-button";
import type { ContractDraft, ContractRow } from "@/lib/sales/contract-draft";
import type { ContractPaper } from "@/lib/sales/contract-paper";
import type { ContractEdit, ContractField } from "../../documents/[id]/contract-edit";
import { goToPlace, PaperLink, PaperPlace, type PlaceField } from "./contract-places";

const inSentence = "w-auto min-w-48 max-w-full";
const places: Record<ContractField, PlaceField> = {
  signing_place: { label: "สถานที่ทำสัญญา", max: 2000 }, signing_date: { label: "วันทำสัญญา", max: 10, kind: "date" },
  full_name: { label: "ชื่อผู้ว่าจ้าง", max: 200 }, employer_national_id: { label: "เลขบัตรประชาชนผู้ว่าจ้าง", max: 13, kind: "numeric", hint: "เว้นว่างได้", size: 13 },
  employer_address: { label: "ที่อยู่ผู้ว่าจ้าง", max: 2000, kind: "long", className: inSentence }, phone: { label: "เบอร์โทรผู้ว่าจ้าง", max: 80, kind: "tel", size: 10 },
  contractor_name: { label: "ชื่อผู้รับจ้าง", max: 300 }, contractor_representative: { label: "ผู้แทนบริษัท", max: 200 },
  contractor_national_id: { label: "เลขบัตรประชาชนผู้แทน", max: 13, kind: "numeric", hint: "เว้นว่างได้", size: 13 }, contractor_address: { label: "ที่อยู่ผู้รับจ้าง", max: 3000, kind: "long", className: inSentence },
  site_address: { label: "สถานที่ก่อสร้าง", max: 2000, kind: "long", className: inSentence }, duration_days: { label: "ระยะเวลาก่อสร้าง (วัน)", max: 4, kind: "numeric" }, start_date: { label: "วันเริ่มก่อสร้าง", max: 10, kind: "date" },
  label: { label: "ชื่องวด", max: 300 }, progress: { label: "ความคืบหน้างวด (%)", max: 3, kind: "numeric" }, percent: { label: "สัดส่วนงวด (%)", max: 6, kind: "decimal" },
  work_description: { label: "รายละเอียดงานงวด", max: 3000, kind: "long", hint: "รายละเอียดงาน เว้นว่างได้" }, clause: { label: "ข้อสัญญาที่", max: 3000, kind: "long" },
  witness_1: { label: "พยานฝ่ายผู้ว่าจ้าง", max: 200, hint: "เว้นว่างได้" }, witness_2: { label: "พยานฝ่ายผู้รับจ้าง", max: 200, hint: "เว้นว่างได้" },
  conditions: { label: "เงื่อนไขแนบท้าย", max: 10000, kind: "long", hint: "เว้นว่างได้" }, notes: { label: "หมายเหตุแนบท้าย", max: 10000, kind: "long", hint: "เว้นว่างได้ ถ้าไม่มีทั้งเงื่อนไขและหมายเหตุ จะไม่พิมพ์หน้านี้" },
};
const isRow = (name: ContractField): name is Exclude<keyof ContractRow, "id"> => ["label", "progress", "percent", "work_description"].includes(name);
const isCustomer = (name: ContractField): name is keyof ContractDraft["customer"] => ["full_name", "phone", "site_address"].includes(name);
const replaceAt = <Row,>(rows: Row[], at: number, row: Row) => rows.map((kept, index) => index === at ? row : kept);
const without = <Row,>(rows: Row[], at: number) => rows.filter((_, index) => index !== at);

function valueOf({ customer, startDate, rows, paper }: ContractDraft, name: ContractField, at: number) {
  if (isRow(name)) return rows[at][name];
  if (isCustomer(name)) return customer[name];
  if (name === "clause") return paper.extra_clauses[at];
  return name === "start_date" ? startDate : paper[name];
}
function typed(draft: ContractDraft, name: ContractField, at: number, value: string): ContractDraft {
  if (isRow(name)) return { ...draft, rows: replaceAt(draft.rows, at, { ...draft.rows[at], [name]: value }) };
  if (isCustomer(name)) return { ...draft, customer: { ...draft.customer, [name]: value } };
  if (name === "start_date") return { ...draft, startDate: value };
  return { ...draft, paper: name === "clause" ? { ...draft.paper, extra_clauses: replaceAt(draft.paper.extra_clauses, at, value) } : { ...draft.paper, [name]: value } satisfies ContractPaper };
}
const idOf = (name: ContractField, at?: number) => `contract-${name}${at === undefined ? "" : `-${at}`}`;

/** The blue places of a construction contract, put where the printed one has its values. `wrong` stop it from being saved, `blank` only from being locked. */
export function contractPlaces(draft: ContractDraft, onChange: (draft: ContractDraft) => void, wrong: Set<string>, blank: Set<string>): ContractEdit {
  const { rows, paper } = draft;
  /** A row that was added or removed is on the paper before the focus moves. */
  function reshape(next: ContractDraft, goTo: string) { flushSync(() => onChange(next)); goToPlace(goTo); }
  const setClauses = (extra_clauses: string[], goTo: string) => reshape({ ...draft, paper: { ...paper, extra_clauses } }, goTo);
  const addButton = (list: "rows" | "clauses", label: string, full: string | false, onClick: () => void): ReactNode => <>
    <Button id={`contract-add-${list}`} type="button" variant="outline" size="auto" className="my-2" disabled={!!full} onClick={onClick}><Plus aria-hidden="true" />{label}</Button>{full && <span className="ml-2 text-sm text-muted-foreground">{full}</span>}</>;
  return {
    place(name, at) {
      const id = idOf(name, at), isWrong = wrong.has(id);
      const text = <PaperPlace id={id} field={places[name]} at={isRow(name) && at !== undefined ? at - 1 : at} value={valueOf(draft, name, at ?? 0)} isBlank={isWrong || blank.has(id)} isWrong={isWrong} onChange={value => onChange(typed(draft, name, at ?? 0, value))} />;
      return name === "clause" ? <span className="flex items-start gap-1">{text}<RemoveButton label={`ลบข้อสัญญาที่ ${at! + 1}`} onClick={() => setClauses(without(paper.extra_clauses, at!), "contract-add-clauses")} /></span> : text;
    },
    again: (name, shown, at) => <PaperLink id={`contract.${idOf(name, at)}`} label={`แก้${places[name].label}`} isOptional onGo={() => goToPlace(idOf(name, at))}>{shown}</PaperLink>,
    add: list => list === "rows"
      ? addButton(list, "เพิ่มงวดงาน", rows.length >= 100 && "ครบ 100 งวดแล้ว", () => reshape({ ...draft, rows: [...rows, { id: crypto.randomUUID(), label: `งวดงาน ${rows.length}`, percent: "", progress: rows.at(-1)?.progress ?? "", work_description: "" }] }, idOf("label", rows.length)))
      : addButton(list, "เพิ่มข้อสัญญา", paper.extra_clauses.length >= 50 && "ครบ 50 ข้อแล้ว", () => setClauses([...paper.extra_clauses, ""], idOf("clause", paper.extra_clauses.length))),
    removeRow: at => rows.length > 1 && <RemoveButton className="align-middle [text-indent:0]" label={`ลบงวดที่ ${at}`} onClick={() => reshape({ ...draft, rows: without(rows, at) }, "contract-add-rows")} />,
  };
}
