"use client";

import { useId, useRef, useState, useTransition, type ReactNode } from "react";
import { Plus, Printer } from "lucide-react";
import type { ActionState } from "@/app/(backoffice)/walkin/action-form";
import { UnsavedChangesGuard } from "@/app/(backoffice)/walkin/unsaved-changes-guard";
import { useConfirm } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { RemoveButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import type { AgreementDetail } from "@/lib/sales/agreement-models";
import { contractAddendumSchema, type KeptAddendum } from "@/lib/sales/contract-paper";
import { formatDate, todayInBangkok } from "@/lib/sales/date";
import { ContractAddendumContent } from "../../documents/[id]/photo-contract-content";
import styles from "./contract-paper.module.css";
import { LongField, useProof } from "./form-parts";
import { Tick, useSure } from "./sure-tick";
import { PaperForm, type Stop } from "./paper-form";
import { PaperFinish, PaperFrame, PaperSide } from "./paper-frame";
import { PaperSteps } from "./paper-steps";

type Contract = AgreementDetail["documents"][number];
type KeptText = NonNullable<KeptAddendum>["input"];
const textOf = ({ date, extra_clauses, conditions, notes }: KeptText) => JSON.stringify([date, extra_clauses, conditions, notes]);
type Action = (state: ActionState, form: FormData) => Promise<ActionState>;

/** Text added to a signed contract: written and printed first, then the signed copy is attached, often days later. Printing keeps the text; going back to it drops the copy. */
export function ContractAddendumForm({ contract, caseId, kept, keep, action }: {
  contract: Contract; caseId: string; kept: KeptAddendum; keep: (version: number | null, input: KeptText | null) => Promise<{ error: string } | { version: number | null }>; action: Action;
}) {
  const formId = useId();
  const fields = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState(kept ? 2 : 1);
  const [date, setDate] = useState(kept?.input.date ?? todayInBangkok);
  const [clauses, setClauses] = useState(kept?.input.extra_clauses.length ? kept.input.extra_clauses : [""]);
  const [conditions, setConditions] = useState(kept?.input.conditions ?? ""), [notes, setNotes] = useState(kept?.input.notes ?? "");
  const [saved, setSaved] = useState(() => ({ version: kept?.version ?? null, text: kept ? textOf(kept.input) : "" }));
  const [error, setError] = useState(""), [isKeeping, startKeeping] = useTransition();
  const { confirm, confirmDialog } = useConfirm();
  const input = { date, extra_clauses: clauses.map(value => value.trim()).filter(Boolean), conditions: conditions.trim(), notes: notes.trim() };
  const isWritten = !!(input.extra_clauses.length || input.conditions || input.notes);
  const isDirty = saved.text ? textOf(input) !== saved.text : isWritten;
  const isReady = contractAddendumSchema.safeParse(input).success;
  // The same first day as `sales_add_contract_addendum`. A later day is fine to print: people sign on it, and the copy is attached from then on.
  const firstDay = contract.payload.contract_paper?.signing_date || undefined;
  const isTooEarly = !!date && !!firstDay && date < firstDay;
  const why = isTooEarly ? `วันที่ทำข้อตกลงต้องไม่ก่อนวันเซ็นสัญญา ${formatDate(firstDay)}` : isReady ? undefined : !date ? "เลือกวันที่ทำข้อตกลงก่อน" : !isWritten ? "เขียนข้อเพิ่มเติม เงื่อนไข หรือหมายเหตุ อย่างน้อยหนึ่งส่วน" : "ข้อความยาวเกินที่กำหนด ตัดให้สั้นลงก่อน";
  const payload = { contract_number: contract.number, contract_paper: contract.payload.contract_paper,
    customer: contract.payload.customer ?? (contract.customer_snapshot ? { full_name: contract.customer_snapshot.full_name, phone: contract.customer_snapshot.phone, site_address: "" } : undefined),
    text_addendum: input };
  const paper = <div className={styles.printAddendum}><ContractAddendumContent payload={payload} /></div>;
  const goToFields = () => fields.current?.querySelector<HTMLElement>(date && !isTooEarly ? "textarea" : "input")?.focus();
  // Kept first: what is on the paper the customer signs is what the page still knows when it comes back.
  const attach = (isPrinting: boolean) => why ? goToFields() : startKeeping(async () => {
    if (isDirty) {
      const result = await keep(saved.version, input);
      if ("error" in result) return setError(result.error);
      setSaved({ version: result.version, text: textOf(input) });
    }
    setError("");
    if (isPrinting) window.print();
    setStep(2);
  });
  // Asked before the save starts: inside it, the question's words would only show once the save is over.
  const startOver = async () => {
    if (!await confirm({ title: "ทิ้งข้อความที่เก็บไว้?", description: "ข้อความที่พิมพ์ไว้จะหาย และกู้คืนไม่ได้", cancelLabel: "เก็บไว้", confirmLabel: "ทิ้งข้อความ" })) return;
    startKeeping(async () => {
      const result = await keep(saved.version, null);
      if ("error" in result) return setError(result.error);
      setError(""); setSaved({ version: null, text: "" }); setDate(todayInBangkok()); setClauses([""]); setConditions(""); setNotes("");
    });
  };

  return <div className="grid min-w-0 gap-4">
    <form id={formId} hidden /><UnsavedChangesGuard formId={formId} isDirty={isDirty} />{confirmDialog}
    <PaperSteps label="ขั้นตอนข้อตกลงแนบท้าย" steps={["เขียนและพิมพ์", "แนบฉบับลงนาม"]} current={step} done={other => other < step} onGo={next => next === 1 ? setStep(1) : attach(false)} />
    {step === 1 ? <PaperFrame isForm label="เขียนและพิมพ์" paper={paper}>
      <PaperSide><div ref={fields} className="grid gap-4">
        <p className="m-0 text-sm text-muted-foreground">อ้างอิงสัญญาเลขที่ {contract.number} · ใช้เพิ่มข้อความเท่านั้น หากเปลี่ยนราคาหรือยอดงวด ให้ใช้เมนูแก้ไขสัญญา</p>
        <Field><FieldLabel htmlFor={`${formId}-date`}>วันที่ทำข้อตกลง</FieldLabel><Input id={`${formId}-date`} type="date" min={firstDay} aria-invalid={isTooEarly || undefined} value={date} onChange={event => setDate(event.target.value)} /></Field>
        {clauses.map((clause, index) => <div key={index} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
          <LongField name="clause" label={`ข้อเพิ่มเติม ${index + 1}`} maxLength={3000} value={clause} onChange={value => setClauses(clauses.map((old, at) => at === index ? value : old))} />
          {clauses.length > 1 && <RemoveButton label={`นำข้อเพิ่มเติม ${index + 1} ออก`} onClick={() => setClauses(clauses.filter((_, at) => at !== index))} />}</div>)}
        <Button type="button" variant="outline" size="auto" className="justify-self-start" disabled={clauses.length >= 50} onClick={() => setClauses([...clauses, ""])}><Plus aria-hidden="true" />เพิ่มข้อ</Button>
        {clauses.length >= 50 && <p className="m-0 text-sm text-muted-foreground">ครบ 50 ข้อแล้ว</p>}
        <LongField name="conditions" label="เงื่อนไข" maxLength={10000} value={conditions} onChange={setConditions} />
        <LongField name="notes" label="หมายเหตุ" maxLength={10000} value={notes} onChange={setNotes} />
      </div></PaperSide>
      <PaperFinish title={why ? "ยังพิมพ์ไม่ได้" : "พร้อมพิมพ์ให้ลงนาม"} note={why ?? "ยังไม่ออกเลขและไม่เปลี่ยนยอดสัญญา พิมพ์แล้วระบบเก็บข้อความไว้ให้ กลับมาแนบฉบับที่ลงนามวันหลังได้"} tone={why ? "stop" : "ready"} error={error}>
        {saved.version && <Button type="button" variant="outline" size="auto" disabled={isKeeping} onClick={startOver}>เริ่มเขียนใหม่</Button>}
        <Button type="button" size="auto" aria-disabled={!!why || undefined} disabled={isKeeping} className="aria-disabled:opacity-60" onClick={() => attach(true)}><Printer aria-hidden="true" />พิมพ์ให้ลงนาม</Button>
      </PaperFinish>
    </PaperFrame> : <AttachSigned action={action} caseId={caseId} input={JSON.stringify(input)} date={date} paper={paper} />}
  </div>;
}

function AttachSigned({ action, caseId, input, date, paper }: { action: Action; caseId: string; input: string; date: string; paper: ReactNode }) {
  const proof = useProof({ caseId, category: "agreement", title: "ฉบับที่ลงนามแล้ว (ต้องแนบ)", missing: "แนบฉบับที่ลงนามแล้วก่อน" });
  const sure = useSure(input, proof.path);
  const stop: Stop | null = date > todayInBangkok() ? { why: `เอกสารลงวันที่ ${formatDate(date)} แนบได้ตั้งแต่วันนั้น` } : proof.stop ?? sure.stop;
  return <PaperForm action={action} label="บันทึกเอกสารแนบท้ายที่ลงนามแล้ว" title="ออกเลขเอกสารแนบท้าย" note="สัญญาเดิมไม่เปลี่ยน ยอดสัญญาไม่เปลี่ยน" stop={stop} paper={paper} side={<>
    <p className="m-0 text-muted-foreground">ข้อความที่พิมพ์แล้วเก็บไว้ให้ ปิดหน้านี้แล้วกลับมาแนบทีหลังได้ ถ้าจะแก้ข้อความ กลับไปขั้นที่ 1 แล้วพิมพ์ให้ลงนามใหม่</p>
    <Button type="button" variant="outline" size="auto" onClick={() => window.print()}><Printer aria-hidden="true" />พิมพ์อีกครั้ง</Button>
    <input type="hidden" name="addendum_input" value={input} />
    {proof.field}
    <Tick {...sure.tick}>เอกสารตรงกับที่พิมพ์และลงนามเรียบร้อยแล้ว</Tick>
  </>} />;
}
