"use client";

import { useActionState, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import type { ActionState } from "@/app/(backoffice)/walkin/action-form";
import { UnsavedChangesGuard } from "@/app/(backoffice)/walkin/unsaved-changes-guard";
import { Button } from "@/components/ui/button";
import { missedCountGap, splitClauses } from "@/lib/sales/contract-clauses";
import { blankFields, dashedId, isPlotField, keptBlanks, paperFieldKeys, paperFields, paperProblem, type PaperField, type PaperValues } from "@/lib/sales/contract-form";
import { ContractFormPaper, type PaperFacts, type PaperSource } from "../../documents/[id]/contract-form-paper";
import type { PrintedContract } from "../../documents/[id]/property-contract";
import { ContractRedo, redoTitles, type Needs } from "./contract-redo";
import { ContractSign } from "./contract-sign";
import { PaperInput, PaperLink, PaperShut, type Shut } from "./contract-places";
import { MissingPlaces, PaperFinish, PaperFrame, PaperHint, PaperSide, ValueSources, type ValueSource } from "./paper-frame";
import { PaperSteps } from "./paper-steps";
import { PrintedNotice, sharedNames } from "./printed-notice";
import { usePaperPanels, type Panel } from "./use-paper-panels";
import { Printer } from "lucide-react";

export type PanelName = PaperSource | "reserve";
type Props = {
  save: (state: ActionState, data: FormData) => Promise<ActionState>; sign: (state: ActionState, data: FormData) => Promise<ActionState>;
  caseId: string; facts: PaperFacts; printed: PrintedContract | null; saved: PaperValues; needs: Needs | null; summaryId: string | null;
  /** `shut` is why this person cannot type the deed and the house number of the plot. */
  unit: { id: string; shut: Shut | null }; today: string; panels: Record<PanelName, Panel>; bookingContractId: string | null;
};
const plain = (key: PaperField, value: string) => key === "id_card_no" ? value.replace(/\D/g, "") : value.trim();
const redone = { sales_confirm_reservation: "ทำสัญญาจองใหม่แล้ว" };

/** The Taraville sale contract, filled in on the paper itself: fill and print, then attach the signed copy (ADR 0093). */
export function ContractForm({ save, sign, caseId, facts, printed, saved, needs, summaryId, unit, today, panels, bookingContractId }: Props) {
  const formId = useId(), router = useRouter();
  const paper = useRef<HTMLDivElement>(null);
  const isPrinted = !!printed && !printed.isStale && !needs; // the last print still is this sale's contract
  const [step, setStep] = useState<1 | 2>(isPrinted ? 2 : 1);
  // What was typed lies over what is saved, so a save in a panel refreshes the paper without losing it. Another plot has its own deed.
  const [typed, setTyped] = useState<{ unitId: string; values: Partial<PaperValues> }>({ unitId: unit.id, values: {} });
  const edits = typed.unitId === unit.id ? typed.values : Object.fromEntries(Object.entries(typed.values).filter(([key]) => !isPlotField(key)));
  const values: PaperValues = { ...saved, ...edits };
  const [hasEdited, setHasEdited] = useState(false); // a form over the paper was saved, so the reservation contract may be a new one
  const isDirty = paperFieldKeys.some(key => plain(key, values[key]) !== plain(key, saved[key]));
  const isReady = isPrinted && !isDirty;
  // The signed copy is compared with the paper as it was printed; filling in shows what the next print would say.
  const paperFacts = step === 2 && isReady ? printed.facts : facts, changed = step === 2 && isReady ? printed.changed : [];
  const { open, press, clearMarks, word, source: from, dialog } = usePaperPanels<PanelName>({ paper, panels, redone,
    next: needs ? redoTitles[needs] : "พิมพ์สัญญาชุดใหม่ก่อนให้ลงนาม", onSaved: () => { setHasEdited(true); setStep(1); } });
  const [saves, setSaves] = useState(0);
  const printing = useRef<{ after: string | null } | null>(null);

  const [state, submit, isPending] = useActionState(async (previous: ActionState, data: FormData) => {
    const result = await save(previous, data);
    if (!result.saved) router.refresh(); // someone else may have saved first: take the new version and keep what was typed
    else if (data.get("intent") === "print") { printing.current = { after: printed?.at ?? null }; setHasEdited(false); setStep(2); } else toast.success("บันทึกแล้ว ยังไม่ได้พิมพ์");
    setSaves(count => count + 1);
    return result;
  }, { error: "" });

  useEffect(() => {
    if (!printing.current || !isReady || step !== 2 || printed.at === printing.current.after) return; // wait for the paper this print kept
    printing.current = null;
    window.scrollTo({ top: 0 });
    requestAnimationFrame(() => window.print());
  }, [isReady, step, saves, printed]);
  useEffect(() => { if (state.field) document.getElementById(`${formId}-${state.field}`)?.focus(); }, [state, formId]);

  const isShut = (key: PaperField) => isPlotField(key) && !!unit.shut;
  function goTo(key: PaperField) {
    if (isShut(key)) return press(`field.${key}`);
    flushSync(() => setStep(1)); // the place to type is drawn by this change
    const input = document.getElementById(`${formId}-${key}`);
    input?.scrollIntoView({ block: "center" });
    input?.focus({ preventScroll: true });
  }
  function type(key: PaperField, value: string) {
    clearMarks();
    setTyped({ unitId: unit.id, values: { ...edits, [key]: key === "id_card_no" ? dashedId(value) : value } });
  }

  const blanks = blankFields(values, facts.buyerAddress, !!missedCountGap(splitClauses(facts.contractText)));
  const problem = paperProblem(values, today);
  const hasNoCount = !!facts.summary.down_cents && facts.summary.down_cents !== "0" && !facts.summary.down_count;
  // Why it cannot be printed, and the place that settles it.
  const stop: { why: string; onGo?: () => void } | null = needs ? { why: redoTitles[needs] } : problem ? { why: problem.error, onGo: () => goTo(problem.field) }
    : hasNoCount ? { why: "สรุปการจองยังไม่มีจำนวนงวดดาวน์ กดที่ข้อ 3.5 เพื่อใส่ก่อนพิมพ์", onGo: () => press("summary.down_count") }
    : !facts.contractText.trim() ? { why: "ยังไม่มีข้อความสัญญา ข้อ 4–13 ให้ผู้บริหารใส่ในตั้งค่าบริษัทก่อน", onGo: () => press("text.clause") } : null;
  const places = [...blanks.map(key => ({ id: key as string, label: paperFields[key].label, onGo: () => goTo(key) })), ...keptBlanks(facts).map(place => ({ ...place, onGo: () => press(place.id) }))];
  const sources: ValueSource[] = [...unit.shut ? [{ name: "ข้อมูลลูกค้า" }, { name: "โฉนดและบ้านเลขที่", why: unit.shut.why }] : [{ name: "ข้อมูลลูกค้า โฉนด บ้านเลขที่" }],
    from("ราคาและแบบบ้าน", "sale", "list_price"), from("สรุปการจอง ของแถม เงื่อนไข", "summary", "booking"), from("แปลงที่จอง", "unit", "unit"),
    from("โครงการและราคาที่ดิน", "project", "name"), from("บริษัทผู้จะขาย", "company", "legal_name")];
  const agreements = [facts.summary.conditions, facts.summary.freebies].filter(text => text.trim()).length;
  const repeat = (key: PaperField, shown: ReactNode) => <PaperLink key={key} id={`field.${key}`} label={`แก้${paperFields[key].label}`} isOptional={paperFields[key].isOptional} onGo={() => goTo(key)}>{shown}</PaperLink>;
  const sheets = <ContractFormPaper facts={paperFacts} values={values} controls={{ repeat,
    field: (key, shown) => isShut(key) && unit.shut ? <PaperShut id={`field.${key}`} label={paperFields[key].label} shut={unit.shut}>{shown}</PaperShut>
      : step === 2 ? repeat(key, shown)
      : <PaperInput id={`${formId}-${key}`} field={key} value={values[key]} today={today} isBlank={blanks.includes(key)} onChange={value => type(key, value)} />,
    link: (source, name, shown, item) => changed.includes(source) ? <PaperShut id={`${source}.${name}`} label={sharedNames[source] ?? ""} shut={{ why: "ค่านี้เปลี่ยนไปแล้วหลังพิมพ์ฉบับนี้ ดูค่าล่าสุดได้ที่ขั้นกรอกและพิมพ์" }}>{shown}</PaperShut> : word(source, name, shown, item) }} />;

  return <>
    <div className="grid gap-4 print:hidden">
      <form id={formId} action={submit} onReset={event => event.preventDefault()} hidden>{paperFieldKeys.map(key => <input key={key} type="hidden" name={key} value={values[key]} />)}</form>
      <UnsavedChangesGuard formId={formId} isDirty={isDirty} />
      <PaperSteps label="ขั้นตอนสัญญา" steps={["กรอกและพิมพ์", "แนบฉบับที่ลงนามแล้ว"]} current={step} done={other => other === 1 && step === 2 && isReady} onGo={next => setStep(next === 1 ? 1 : 2)} />
      {needs && <ContractRedo needs={needs} caseId={caseId} shut={needs === "money" ? undefined : panels[needs === "summary" ? "summary" : "reserve"].shut} onOpen={open} />}
      {!needs && hasEdited && bookingContractId && <p className="m-0">สัญญาจองฉบับล่าสุด: <a href={`/sales/documents/${bookingContractId}`} target="_blank" rel="noopener">เปิดสัญญาจองเพื่อพิมพ์</a></p>}
      {printed && !needs && (printed.isStale || (step === 2 && isReady)) && <PrintedNotice printed={printed} onPrint={step === 2 ? () => setStep(1) : undefined} />}
      <PaperFrame label={step === 1 ? "ก่อนพิมพ์สัญญา" : "แนบฉบับที่ลงนามแล้ว"} paper={<>
        {step === 1 ? <PaperHint sources={[...sources, from("ข้อความสัญญา", "text", "clause")]} />
          : <div className="flex flex-wrap items-center justify-between gap-3"><p className="m-0 text-muted-foreground">ถ้าจะแก้ค่าไหน ให้กดค่านั้นบนสัญญา แล้วพิมพ์ให้ลงนามใหม่</p>
            {isReady && <Button type="button" variant="outline" size="auto" onClick={() => window.print()}><Printer aria-hidden="true" />พิมพ์ทั้งชุด</Button>}</div>}
        <div ref={paper}>{sheets}</div></>}>
        {step === 1 ? <>
          <PaperSide><MissingPlaces places={places} note="ถ้าไม่กรอก จะพิมพ์เป็นเส้นให้เขียนเอง" /><ValueSources sources={sources} /></PaperSide>
          <PaperFinish title={stop ? "ยังพิมพ์ไม่ได้" : "พร้อมพิมพ์ให้ลงนาม"} tone={stop ? "stop" : "wait"} error={state.error}
            note={stop?.why ?? `ข้อมูลลูกค้าบันทึกไว้ที่งานขายนี้ ข้อมูลโฉนดและบ้านบันทึกไว้ที่แปลง ${facts.summary.plot} ช่องอื่นเก็บไว้กับสัญญาฉบับนี้`}>
            <Button type="submit" form={formId} name="intent" value="print" size="auto" disabled={isPending} aria-disabled={!!stop || undefined} className="aria-disabled:opacity-60"
              onClick={event => { if (!stop) return; event.preventDefault(); stop.onGo?.(); }}>{isPending ? "กำลังบันทึก…" : "บันทึกและพิมพ์ทั้งชุด"}</Button>
            {isDirty && !problem && <Button type="submit" form={formId} name="intent" value="save" variant="outline" size="auto" disabled={isPending}>บันทึกไว้ก่อน</Button>}
          </PaperFinish>
        </> : <ContractSign action={sign} caseId={caseId} facts={paperFacts} agreements={agreements} contractDate={values.contract_date} today={today} summaryId={summaryId}
          onEdit={panels.summary.shut ? undefined : button => open("summary", { name: "booking" }, button)}
          blocked={needs ? redoTitles[needs] : isReady ? "" : "มีข้อมูลที่แก้แล้วยังไม่ได้พิมพ์ กลับไปบันทึกและพิมพ์ใหม่ก่อน"} />}
      </PaperFrame>
    </div>
    <div className="hidden print:block">{isReady ? <ContractFormPaper facts={printed.facts} values={values} /> : <p>ยังไม่ได้บันทึก กด “บันทึกและพิมพ์ทั้งชุด” ในหน้าสัญญาก่อนพิมพ์</p>}</div>
    {dialog}
  </>;
}
