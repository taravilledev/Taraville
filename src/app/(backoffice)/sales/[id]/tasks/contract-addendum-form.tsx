"use client";

import { useId, useRef, useState, type ReactNode } from "react";
import { Plus, Printer } from "lucide-react";
import type { ActionState } from "@/app/(backoffice)/walkin/action-form";
import { UnsavedChangesGuard } from "@/app/(backoffice)/walkin/unsaved-changes-guard";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { RemoveButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import type { AgreementDetail } from "@/lib/sales/agreement-models";
import { contractAddendumSchema } from "@/lib/sales/contract-paper";
import { todayInBangkok } from "@/lib/sales/date";
import { ContractAddendumContent } from "../../documents/[id]/photo-contract-content";
import styles from "./contract-paper.module.css";
import { LongField, Tick, useProof } from "./form-parts";
import { PaperForm, type Stop } from "./paper-form";
import { PaperFinish, PaperFrame, PaperSide } from "./paper-frame";
import { PaperSteps } from "./paper-steps";

type Contract = AgreementDetail["documents"][number];
type Action = (state: ActionState, form: FormData) => Promise<ActionState>;

/** Text added to a signed contract: written and printed first, then the signed copy is attached. Nothing is kept until then, and going back to the text drops the copy. */
export function ContractAddendumForm({ contract, caseId, action }: { contract: Contract; caseId: string; action: Action }) {
  const formId = useId();
  const fields = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState(1);
  const [date, setDate] = useState(todayInBangkok);
  const [clauses, setClauses] = useState([""]);
  const [conditions, setConditions] = useState(""), [notes, setNotes] = useState("");
  const input = { date, extra_clauses: clauses.map(value => value.trim()).filter(Boolean), conditions: conditions.trim(), notes: notes.trim() };
  const isWritten = !!(input.extra_clauses.length || input.conditions || input.notes);
  const isReady = contractAddendumSchema.safeParse(input).success;
  const why = isReady ? undefined : !date ? "เลือกวันที่ทำข้อตกลงก่อน" : !isWritten ? "เขียนข้อเพิ่มเติม เงื่อนไข หรือหมายเหตุ อย่างน้อยหนึ่งส่วน" : "ข้อความยาวเกินที่กำหนด ตัดให้สั้นลงก่อน";
  const payload = { contract_number: contract.number, contract_paper: contract.payload.contract_paper,
    customer: contract.payload.customer ?? (contract.customer_snapshot ? { full_name: contract.customer_snapshot.full_name, phone: contract.customer_snapshot.phone, site_address: "" } : undefined),
    text_addendum: input };
  const paper = <div className={styles.printAddendum}><ContractAddendumContent payload={payload} /></div>;
  const goToFields = () => fields.current?.querySelector<HTMLElement>(date ? "textarea" : "input")?.focus();
  const print = () => { if (why) return goToFields(); window.print(); setStep(2); };

  return <div className="grid min-w-0 gap-4">
    <form id={formId} hidden /><UnsavedChangesGuard formId={formId} isDirty={isWritten} />
    <PaperSteps label="ขั้นตอนข้อตกลงแนบท้าย" steps={["เขียนและพิมพ์", "แนบฉบับลงนาม"]} current={step} done={other => other < step} onGo={next => next === 1 || !why ? setStep(next) : goToFields()} />
    {step === 1 ? <PaperFrame isForm label="เขียนและพิมพ์" paper={paper}>
      <PaperSide><div ref={fields} className="grid gap-4">
        <p className="m-0 text-sm text-muted-foreground">อ้างอิงสัญญาเลขที่ {contract.number} · ใช้เพิ่มข้อความเท่านั้น หากเปลี่ยนราคาหรือยอดงวด ให้ใช้เมนูแก้ไขสัญญา</p>
        <Field><FieldLabel htmlFor={`${formId}-date`}>วันที่ทำข้อตกลง</FieldLabel><Input id={`${formId}-date`} type="date" value={date} onChange={event => setDate(event.target.value)} /></Field>
        {clauses.map((clause, index) => <div key={index} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
          <LongField name="clause" label={`ข้อเพิ่มเติม ${index + 1}`} maxLength={3000} value={clause} onChange={value => setClauses(clauses.map((old, at) => at === index ? value : old))} />
          {clauses.length > 1 && <RemoveButton label={`นำข้อเพิ่มเติม ${index + 1} ออก`} onClick={() => setClauses(clauses.filter((_, at) => at !== index))} />}</div>)}
        <Button type="button" variant="outline" size="auto" className="justify-self-start" disabled={clauses.length >= 50} onClick={() => setClauses([...clauses, ""])}><Plus aria-hidden="true" />เพิ่มข้อ</Button>
        <LongField name="conditions" label="เงื่อนไข" maxLength={10000} value={conditions} onChange={setConditions} />
        <LongField name="notes" label="หมายเหตุ" maxLength={10000} value={notes} onChange={setNotes} />
      </div></PaperSide>
      <PaperFinish title={why ? "ยังพิมพ์ไม่ได้" : "พร้อมพิมพ์ให้ลงนาม"} note={why ?? "ยังไม่ออกเลขและไม่เปลี่ยนยอดสัญญา พิมพ์แล้วไปแนบฉบับที่ลงนามในขั้นถัดไป"} tone={why ? "stop" : "ready"} error="">
        <Button type="button" size="auto" aria-disabled={!!why || undefined} className="aria-disabled:opacity-60" onClick={print}><Printer aria-hidden="true" />พิมพ์ให้ลงนาม</Button>
      </PaperFinish>
    </PaperFrame> : <AttachSigned action={action} caseId={caseId} input={JSON.stringify(input)} paper={paper} />}
  </div>;
}

function AttachSigned({ action, caseId, input, paper }: { action: Action; caseId: string; input: string; paper: ReactNode }) {
  const [isSure, setIsSure] = useState(false);
  const proof = useProof({ caseId, category: "agreement", title: "ฉบับที่ลงนามแล้ว (ต้องแนบ)", missing: "แนบฉบับที่ลงนามแล้วก่อน" });
  const stop: Stop | null = proof.stop ?? (isSure ? null : { why: "ติ๊กยืนยันก่อน", field: "confirmed", isTick: true });
  return <PaperForm action={action} label="บันทึกเอกสารแนบท้ายที่ลงนามแล้ว" title="ออกเลขเอกสารแนบท้าย" note="สัญญาเดิมไม่เปลี่ยน ยอดสัญญาไม่เปลี่ยน" stop={stop} paper={paper} side={<>
    <p className="m-0 text-muted-foreground">ถ้าจะแก้ข้อความ กลับไปขั้นที่ 1 แล้วพิมพ์ให้ลงนามใหม่</p>
    <Button type="button" variant="outline" size="auto" onClick={() => window.print()}><Printer aria-hidden="true" />พิมพ์อีกครั้ง</Button>
    <input type="hidden" name="addendum_input" value={input} />
    {proof.field}
    <Tick name="confirmed" checked={isSure} onChange={event => setIsSure(event.target.checked)}>เอกสารตรงกับที่พิมพ์และลงนามเรียบร้อยแล้ว</Tick>
  </>} />;
}
