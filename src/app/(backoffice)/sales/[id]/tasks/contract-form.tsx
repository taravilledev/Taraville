"use client";

import { useActionState, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import type { ActionState } from "@/app/(backoffice)/walkin/action-form";
import { UnsavedChangesGuard } from "@/app/(backoffice)/walkin/unsaved-changes-guard";
import { formErrorClass } from "@/components/form-feedback";
import { panelClass } from "@/components/panel";
import { Button } from "@/components/ui/button";
import { missedCountGap, splitClauses } from "@/lib/sales/contract-clauses";
import { blankFields, dashedId, isPlotField, paperFieldKeys, paperFields, paperProblem, type PaperField, type PaperValues } from "@/lib/sales/contract-form";
import { cn } from "@/lib/utils";
import { ContractFormPaper, type PaperFacts, type PaperSource } from "../../documents/[id]/contract-form-paper";
import { ContractRedo, redoTitles, type Needs } from "./contract-redo";
import { ContractSign } from "./contract-sign";
import { EditPanel, type PanelTarget } from "./edit-panel";
import { PaperInput, PaperLink } from "./contract-places";
import { Printer } from "lucide-react";

export type PanelName = PaperSource | "plot" | "reserve";
/** `form` is null for someone who may not change it; `note` then says who can. */
export type Panel = { title: string; note: string; form: ReactNode };
type Props = {
  save: (state: ActionState, data: FormData) => Promise<ActionState>; sign: (state: ActionState, data: FormData) => Promise<ActionState>;
  caseId: string; facts: PaperFacts; saved: PaperValues; isSaved: boolean; needs: Needs | null; summaryId: string | null;
  unit: { id: string; can_edit: boolean }; today: string; panels: Record<PanelName, Panel>; bookingContractId: string | null;
};
type Opened = { before: Map<string, string[]>; link: HTMLElement; top: number; facts: PaperFacts; saved?: string };
const plain = (key: PaperField, value: string) => key === "id_card_no" ? value.replace(/\D/g, "") : value.trim();
const linksOf = (paper: HTMLElement) => [...paper.querySelectorAll<HTMLElement>("[data-go]")];
/** What a link stands for: a clause is linked by its number alone. */
const textOf = (link: HTMLElement) => (link.dataset.go === "text.clause" ? link.parentElement : link)?.textContent ?? "";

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
  const [panel, setPanel] = useState<{ name: PanelName; target: PanelTarget } | null>(null);
  const opened = useRef<Opened | null>(null);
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
  // A panel was saved and the page behind it is fresh: keep the clicked value where it was and mark every value that followed the change.
  useEffect(() => {
    const was = opened.current;
    if (!was?.saved || was.facts === facts || !paper.current) return;
    opened.current = null;
    const changed = linksOf(paper.current).filter(link => !was.before.get(link.dataset.go ?? "")?.includes(textOf(link)));
    changed.forEach(link => link.setAttribute("data-hit", ""));
    if (was.link.isConnected) window.scrollBy(0, was.link.getBoundingClientRect().top - was.top);
    toast.success(was.saved === "sales_confirm_reservation" ? "ทำสัญญาจองใหม่แล้ว" : `บันทึกแล้ว${changed.length ? ` ค่าที่เปลี่ยนตามเป็นสีเขียว ${changed.length} จุด` : ""}`,
      { description: needs ? redoTitles[needs] : "พิมพ์สัญญาชุดใหม่ก่อนให้ลงนาม" });
  }, [facts, saves, needs]);
  const clearMarks = () => paper.current?.querySelectorAll("[data-hit]").forEach(link => link.removeAttribute("data-hit"));

  function open(name: PanelName, target: PanelTarget, link: HTMLElement) {
    clearMarks();
    const before = new Map<string, string[]>();
    if (paper.current) for (const item of linksOf(paper.current)) before.set(item.dataset.go ?? "", [...before.get(item.dataset.go ?? "") ?? [], textOf(item)]);
    opened.current = { before, link, top: link.getBoundingClientRect().top, facts };
    setPanel({ name, target });
  }
  function onSaved(call: string) {
    if (opened.current) opened.current.saved = call;
    setIsOutdated(true); setStep(1); setSaves(count => count + 1);
  }
  function goTo(key: PaperField, link: HTMLElement) {
    if (isPlotField(key) && !unit.can_edit) return open("plot", { name: key }, link);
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
  const noCount = !!facts.summary.down_cents && facts.summary.down_cents !== "0" && !facts.summary.down_count;
  const blocked = (needs && redoTitles[needs]) || problem?.error || (noCount ? "สรุปการจองยังไม่มีจำนวนงวดดาวน์ กดที่ข้อ 3.5 เพื่อใส่ก่อนพิมพ์" : "") || (facts.contractText.trim() ? "" : "ยังไม่มีข้อความสัญญา ข้อ 4–13 ให้ผู้บริหารใส่ในตั้งค่าบริษัทก่อน");
  const agreements = [facts.summary.conditions, facts.summary.freebies].filter(text => text.trim()).length;
  const repeat = (key: PaperField, shown: ReactNode) => <PaperLink key={key} id={`field.${key}`} label={`แก้${paperFields[key].label}`} onGo={link => goTo(key, link)}>{shown}</PaperLink>;
  const sheets = <ContractFormPaper facts={facts} values={values} controls={{ repeat,
    field: (key, shown) => step === 2 || (isPlotField(key) && !unit.can_edit) ? repeat(key, shown)
      : <PaperInput id={`${formId}-${key}`} field={key} value={values[key]} today={today} isBlank={blanks.includes(key)} onChange={value => type(key, value)} />,
    link: (source, name, shown, item) => <PaperLink id={`${source}.${name}`} label={panels[source].title} onGo={link => open(source, { name, item }, link)}>{shown}</PaperLink> }} />;
  const steps = ["กรอกและพิมพ์", "แนบฉบับที่ลงนามแล้ว"].map((label, index) => <li key={label} className="flex items-center gap-2">
    <button type="button" aria-current={step === index + 1 ? "step" : undefined} onClick={() => setStep(index === 0 ? 1 : 2)}
      className="flex min-h-(--tap-min) cursor-pointer items-center gap-2 border-0 bg-transparent p-0 text-start text-muted-foreground aria-[current=step]:font-bold aria-[current=step]:text-foreground">
      <span className={cn("grid size-7 shrink-0 place-items-center rounded-full border-2 border-control-border", step === index + 1 && "border-primary bg-primary text-primary-foreground")}>{index === 0 && step === 2 && isReady ? "✓" : index + 1}</span>{label}</button></li>);

  return <>
    <div className="grid gap-4 print:hidden">
      <form id={formId} action={submit} onReset={event => event.preventDefault()} hidden>{paperFieldKeys.map(key => <input key={key} type="hidden" name={key} value={values[key]} />)}</form>
      <UnsavedChangesGuard formId={formId} isDirty={isDirty} />
      <ol className="m-0 flex list-none flex-wrap gap-x-8 gap-y-1 p-0">{steps}</ol>
      {needs && <ContractRedo needs={needs} caseId={caseId} onOpen={open} />}
      {!needs && isOutdated && bookingContractId && <p className="m-0">สัญญาจองฉบับล่าสุด: <a href={`/sales/documents/${bookingContractId}`} target="_blank" rel="noopener">เปิดสัญญาจองเพื่อพิมพ์</a></p>}
      {step === 1 ? <>
        <p className="m-0 text-muted-foreground">กรอกช่อง<span className="mx-1.5 border-b-2 border-primary bg-primary-tint px-2 text-foreground">สีฟ้า</span>ได้เลย ถ้าจะแก้<span className="mx-1.5 border-b border-primary text-primary">ค่าที่ขีดเส้นใต้</span>ให้กดค่านั้น แล้วแก้ในแผงที่เปิดขึ้น</p>
        <div className="flex flex-wrap items-center gap-2"><strong className={blanks.length ? undefined : "text-success-ink"}>{blanks.length ? `ยังว่าง ${blanks.length} ช่อง` : "✓ กรอกครบแล้ว"}</strong>
          {blanks.map(key => <button key={key} type="button" onClick={event => goTo(key, event.currentTarget)}
            className="min-h-(--tap-min) cursor-pointer rounded-t-sm border-0 border-b-2 border-dashed border-warn-ink bg-warn-tint px-3 text-foreground">{paperFields[key].label}</button>)}
          {blanks.length > 0 && <span className="text-sm text-muted-foreground">ถ้าไม่กรอก จะพิมพ์เป็นเส้นให้เขียนเอง</span>}</div>
        <div ref={paper}>{sheets}</div>
        <section className={cn(panelClass, "flex flex-wrap items-center justify-between gap-4")}>
          <div className="min-w-0 flex-[1_1_20rem]"><strong className="text-lg">{blocked ? "ยังพิมพ์ไม่ได้" : "พร้อมพิมพ์ให้ลงนาม"}</strong>
            <p className={cn("m-0", blocked ? "text-destructive" : "text-muted-foreground")} role="status">{blocked
              || `ข้อมูลลูกค้าบันทึกไว้ที่งานขายนี้ ข้อมูลโฉนดและบ้านบันทึกไว้ที่แปลง ${facts.summary.plot} ช่องอื่นเก็บไว้กับสัญญาฉบับนี้`}</p>
            {state.error && <p className={formErrorClass} role="alert">{state.error}</p>}</div>
          <div className="flex flex-wrap gap-3">
            {isDirty && !problem && <Button type="submit" form={formId} name="intent" value="save" variant="outline" size="auto" disabled={isPending}>บันทึกไว้ก่อน</Button>}
            <Button type="submit" form={formId} name="intent" value="print" size="auto" disabled={isPending} aria-disabled={!!blocked || undefined} className="aria-disabled:opacity-60"
              onClick={event => { if (!blocked) return; event.preventDefault(); if (problem && !needs) goTo(problem.field, event.currentTarget); }}>{isPending ? "กำลังบันทึก…" : "บันทึกและพิมพ์ทั้งชุด"}</Button>
          </div>
        </section>
      </> : <ContractSign action={sign} caseId={caseId} facts={facts} agreements={agreements} contractDate={values.contract_date} today={today} summaryId={summaryId}
          onEdit={link => open("summary", { name: "booking" }, link)} blocked={needs ? redoTitles[needs] : isReady ? "" : "มีข้อมูลที่แก้แล้วยังไม่ได้พิมพ์ กลับไปบันทึกและพิมพ์ใหม่ก่อน"}>
        <div className="flex flex-wrap items-center justify-between gap-3"><p className="m-0 text-muted-foreground">ถ้าจะแก้ค่าไหน ให้กดค่านั้นบนสัญญา แล้วพิมพ์ให้ลงนามใหม่</p>
          {isReady && <Button type="button" variant="outline" size="auto" onClick={() => window.print()}><Printer aria-hidden="true" />พิมพ์ทั้งชุด</Button>}</div>
        <div ref={paper}>{sheets}</div>
      </ContractSign>}
    </div>
    <div className="hidden print:block">{isReady ? <ContractFormPaper facts={facts} values={values} /> : <p>ยังไม่ได้บันทึก กด “บันทึกและพิมพ์ทั้งชุด” ในหน้าสัญญาก่อนพิมพ์</p>}</div>
    {panel && <EditPanel title={panels[panel.name].title} note={panels[panel.name].note} target={panel.target} onClose={() => setPanel(null)} onSaved={onSaved}>{panels[panel.name].form}</EditPanel>}
  </>;
}
