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
import { cn } from "@/lib/utils";
import { ContractFormPaper, type PaperFacts, type PaperSource } from "../../documents/[id]/contract-form-paper";
import { ContractRedo, redoTitles, type Needs } from "./contract-redo";
import { ContractSign } from "./contract-sign";
import { EditPanel } from "./edit-panel";
import { PaperInput, PaperLink, PaperShut, type Shut } from "./contract-places";
import { MissingPlaces, PaperFinish, PaperFrame, PaperSide, ValueSources, type ValueSource } from "./paper-frame";
import { usePaperPanels } from "./use-paper-panels";
import { Printer } from "lucide-react";

export type PanelName = PaperSource | "reserve";
/** The form that keeps a value, or why this person cannot open it. */
export type Panel = { title: string } & ({ note: string; form: ReactNode; shut?: undefined } | { shut: Shut });
type Props = {
  save: (state: ActionState, data: FormData) => Promise<ActionState>; sign: (state: ActionState, data: FormData) => Promise<ActionState>;
  caseId: string; facts: PaperFacts; saved: PaperValues; isSaved: boolean; needs: Needs | null; summaryId: string | null;
  /** `shut` is why this person cannot type the deed and the house number of the plot. */
  unit: { id: string; shut: Shut | null }; today: string; panels: Record<PanelName, Panel>; bookingContractId: string | null;
};
const plain = (key: PaperField, value: string) => key === "id_card_no" ? value.replace(/\D/g, "") : value.trim();
const redone = { sales_confirm_reservation: "ทำสัญญาจองใหม่แล้ว" };

/** The Taraville sale contract, filled in on the paper itself: fill and print, then attach the signed copy (ADR 0093). */
export function ContractForm({ save, sign, caseId, facts, saved, isSaved, needs, summaryId, unit, today, panels, bookingContractId }: Props) {
  const formId = useId(), router = useRouter();
  const paper = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState<1 | 2>(isSaved && !needs ? 2 : 1);
  // What was typed lies over what is saved, so a save in a panel refreshes the paper without losing it. Another plot has its own deed.
  const [typed, setTyped] = useState<{ unitId: string; values: Partial<PaperValues> }>({ unitId: unit.id, values: {} });
  const edits = typed.unitId === unit.id ? typed.values : Object.fromEntries(Object.entries(typed.values).filter(([key]) => !isPlotField(key)));
  const values: PaperValues = { ...saved, ...edits };
  const [isOutdated, setIsOutdated] = useState(false); // something the printed paper shows was saved after it was printed
  const isDirty = paperFieldKeys.some(key => plain(key, values[key]) !== plain(key, saved[key]));
  const isReady = isSaved && !isDirty && !isOutdated && !needs;
  const { panel, open, press, saved: onSaved, clearMarks, close } = usePaperPanels<PanelName>({ paper, version: facts, redone,
    next: needs ? redoTitles[needs] : "พิมพ์สัญญาชุดใหม่ก่อนให้ลงนาม", onSaved: () => { setIsOutdated(true); setStep(1); } });
  const [saves, setSaves] = useState(0);
  const shouldPrint = useRef(false);

  const [state, submit, isPending] = useActionState(async (previous: ActionState, data: FormData) => {
    const result = await save(previous, data);
    if (!result.saved) router.refresh(); // someone else may have saved first: take the new version and keep what was typed
    else if (data.get("intent") === "print") { shouldPrint.current = true; setIsOutdated(false); setStep(2); } else toast.success("บันทึกแล้ว ยังไม่ได้พิมพ์");
    setSaves(count => count + 1);
    return result;
  }, { error: "" });

  useEffect(() => {
    if (!shouldPrint.current || !isReady || step !== 2) return;
    shouldPrint.current = false;
    window.scrollTo({ top: 0 });
    requestAnimationFrame(() => window.print());
  }, [isReady, step, saves]);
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
  const from = (name: string, source: PaperSource, field: string): ValueSource => {
    const { shut } = panels[source];
    return shut ? { name, why: shut.why } : { name, onEdit: button => open(source, { name: field }, button) };
  };
  const sources: ValueSource[] = [...unit.shut ? [{ name: "ข้อมูลลูกค้า" }, { name: "โฉนดและบ้านเลขที่", why: unit.shut.why }] : [{ name: "ข้อมูลลูกค้า โฉนด บ้านเลขที่" }],
    from("ราคาและแบบบ้าน", "sale", "list_price"), from("สรุปการจอง ของแถม เงื่อนไข", "summary", "booking"), from("แปลงที่จอง", "unit", "unit"),
    from("โครงการและราคาที่ดิน", "project", "name"), from("บริษัทผู้จะขาย", "company", "legal_name")];
  const agreements = [facts.summary.conditions, facts.summary.freebies].filter(text => text.trim()).length;
  const repeat = (key: PaperField, shown: ReactNode) => <PaperLink key={key} id={`field.${key}`} label={`แก้${paperFields[key].label}`} isOptional={paperFields[key].isOptional} onGo={() => goTo(key)}>{shown}</PaperLink>;
  const sheets = <ContractFormPaper facts={facts} values={values} controls={{ repeat,
    field: (key, shown) => isShut(key) && unit.shut ? <PaperShut id={`field.${key}`} label={paperFields[key].label} shut={unit.shut}>{shown}</PaperShut>
      : step === 2 ? repeat(key, shown)
      : <PaperInput id={`${formId}-${key}`} field={key} value={values[key]} today={today} isBlank={blanks.includes(key)} onChange={value => type(key, value)} />,
    link: (source, name, shown, item) => {
      const { title, shut } = panels[source], id = `${source}.${name}`;
      return shut ? <PaperShut id={id} label={title} shut={shut}>{shown}</PaperShut> : <PaperLink id={id} label={title} onGo={link => open(source, { name, item }, link)}>{shown}</PaperLink>;
    } }} />;
  const hasShut = !!unit.shut || (["sale", "unit", "summary", "project", "company", "text"] as const).some(source => panels[source].shut);
  const form = panel && panels[panel.name];
  const steps = ["กรอกและพิมพ์", "แนบฉบับที่ลงนามแล้ว"].map((label, index) => <li key={label} className="flex items-center gap-2">
    <button type="button" aria-current={step === index + 1 ? "step" : undefined} onClick={() => setStep(index === 0 ? 1 : 2)}
      className="flex min-h-(--tap-min) cursor-pointer items-center gap-2 border-0 bg-transparent p-0 text-start text-muted-foreground aria-[current=step]:font-bold aria-[current=step]:text-foreground">
      <span className={cn("grid size-7 shrink-0 place-items-center rounded-full border-2 border-control-border", step === index + 1 && "border-primary bg-primary text-primary-foreground")}>{index === 0 && step === 2 && isReady ? "✓" : index + 1}</span>{label}</button></li>);

  return <>
    <div className="grid gap-4 print:hidden">
      <form id={formId} action={submit} onReset={event => event.preventDefault()} hidden>{paperFieldKeys.map(key => <input key={key} type="hidden" name={key} value={values[key]} />)}</form>
      <UnsavedChangesGuard formId={formId} isDirty={isDirty} />
      <ol className="m-0 flex list-none flex-wrap gap-x-8 gap-y-1 p-0">{steps}</ol>
      {needs && <ContractRedo needs={needs} caseId={caseId} shut={needs === "money" ? undefined : panels[needs === "summary" ? "summary" : "reserve"].shut} onOpen={open} />}
      {!needs && isOutdated && bookingContractId && <p className="m-0">สัญญาจองฉบับล่าสุด: <a href={`/sales/documents/${bookingContractId}`} target="_blank" rel="noopener">เปิดสัญญาจองเพื่อพิมพ์</a></p>}
      <PaperFrame label={step === 1 ? "ก่อนพิมพ์สัญญา" : "แนบฉบับที่ลงนามแล้ว"} paper={<>
        {step === 1 ? <p className="m-0 text-muted-foreground">กรอกช่อง<span className="mx-1.5 border-b-2 border-primary bg-primary-tint px-2 text-foreground">สีฟ้า</span>ได้เลย ถ้าจะแก้<span className="mx-1.5 border-b border-primary text-primary">ค่าที่ขีดเส้นใต้</span>ให้กดค่านั้น แล้วแก้ในแผงที่เปิดขึ้น
          {hasShut && <> ส่วน<span className="mx-1.5 border-b border-dotted border-foreground text-foreground">ค่าที่ขีดเส้นประ</span>แก้ที่นี่ไม่ได้ กดดูเหตุผลได้</>}</p>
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
        </> : <ContractSign action={sign} caseId={caseId} facts={facts} agreements={agreements} contractDate={values.contract_date} today={today} summaryId={summaryId}
          onEdit={panels.summary.shut ? undefined : button => open("summary", { name: "booking" }, button)}
          blocked={needs ? redoTitles[needs] : isReady ? "" : "มีข้อมูลที่แก้แล้วยังไม่ได้พิมพ์ กลับไปบันทึกและพิมพ์ใหม่ก่อน"} />}
      </PaperFrame>
    </div>
    <div className="hidden print:block">{isReady ? <ContractFormPaper facts={facts} values={values} /> : <p>ยังไม่ได้บันทึก กด “บันทึกและพิมพ์ทั้งชุด” ในหน้าสัญญาก่อนพิมพ์</p>}</div>
    {panel && form && !form.shut && <EditPanel title={form.title} note={form.note} target={panel.target} onClose={close} onSaved={onSaved}>{form.form}</EditPanel>}
  </>;
}
