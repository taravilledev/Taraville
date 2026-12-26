"use client";

import { useRef, useState } from "react";
import type { ActionState } from "@/app/(backoffice)/walkin/action-form";
import { Button } from "@/components/ui/button";
import type { AgreementDetail } from "@/lib/sales/agreement-models";
import type { SalesCase } from "@/lib/sales/models";
import { formatMoney } from "@/lib/sales/money";
import { houseFields, quotationInput, quotationProblems, startQuotation } from "@/lib/sales/quotation-draft";
import type { PanelSource } from "../../documents/[id]/paper-word";
import { goToPlace } from "./contract-places";
import { Tick, useSure } from "./sure-tick";
import { PaperForm } from "./paper-form";
import { MissingPlaces } from "./paper-frame";
import { QuotationSheet } from "./quotation-sheet";
import { usePaperPanels, type Panel } from "./use-paper-panels";

/** A new edition of the quotation, typed on the printed quotation itself (ADR 0096). */
export function QuotationEditor({ sale, agreement, designArea, isDesignFree, issuerName, panels, action }: {
  sale: SalesCase; agreement: AgreementDetail | null; designArea?: string | null; isDesignFree?: boolean; issuerName: string;
  panels: Partial<Record<PanelSource, Panel>>; action: (state: ActionState, data: FormData) => Promise<ActionState>;
}) {
  const latest = agreement?.documents.filter(doc => doc.kind === "quotation").sort((a, b) => b.revision - a.revision)[0];
  const [start] = useState(() => startQuotation(sale, latest?.payload, designArea, latest?.customer_snapshot));
  const [draft, setDraft] = useState(start);
  const paper = useRef<HTMLDivElement>(null);
  const { word, source, dialog } = usePaperPanels({ paper, panels });
  const problems = quotationProblems(draft), input = quotationInput(draft), value = JSON.stringify(input), sure = useSure(value);
  const brief: Partial<Record<string, string>> = sale.house_brief ?? {}, newer = houseFields.filter(({ key }) => brief[key] && brief[key] !== draft.house[key]);
  return <>
    <PaperForm action={action} label="บันทึกเป็นฉบับใหม่" paperRef={paper} isDirty={JSON.stringify(start) !== JSON.stringify(draft)}
      stop={problems[0] ? { why: problems[0].why, onGo: () => goToPlace(problems[0].id) } : sure.stop}
      title={draft.isUnpriced ? "ฉบับประมาณราคา" : `ราคาก่อสร้าง ${formatMoney(input.total_cents ?? "0")} บาท`}
      note={draft.isUnpriced ? "ต้องเพิ่มราคาในฉบับถัดไป ก่อนบันทึกลูกค้ายอมรับและเตรียมสัญญา" : latest ? "ได้เลขใหม่ และฉบับก่อนที่ลูกค้ายังไม่ยอมรับจะถูกยกเลิก" : "ได้เลขใบเสนอราคาเมื่อบันทึก"}
      sources={[{ name: "ข้อมูลทั้งใบ" }, source("ค่าออกแบบ", "deal", "design_fee"), source("บริษัทผู้ออกเอกสาร", "company", "legal_name")]}
      side={<>
        <input type="hidden" name="quotation_input" value={value} />
        <p className="m-0 text-muted-foreground">{latest ? `เริ่มจากฉบับที่ ${latest.revision}` : "ฉบับแรกของโครงการนี้"} ใบที่เห็นคือใบที่พิมพ์ ชื่อ เบอร์โทร และที่อยู่ลูกค้าบนใบนี้จะบันทึกกลับไปที่ข้อมูลลูกค้าของโครงการด้วย</p>
        <MissingPlaces places={problems.map(({ id, label }) => ({ id, label, onGo: () => goToPlace(id) }))} note="ต้องแก้ให้ครบก่อนบันทึก" />
        {newer.length > 0 && <section className="grid gap-2"><strong>ความต้องการล่าสุดของลูกค้าไม่ตรงกับใบนี้</strong>{newer.map(({ key, label }) => <Button key={key} type="button" variant="outline" size="auto" className="justify-between"
          onClick={() => setDraft({ ...draft, house: { ...draft.house, [key]: brief[key]! } })}><span>{label} {brief[key]}</span><span className="text-primary">ใช้ค่านี้</span></Button>)}</section>}
        <Tick {...sure.tick}>{latest?.state === "offered" ? "ตรวจทั้งใบแล้ว ออกฉบับใหม่และยกเลิกฉบับที่เสนอไว้" : "ตรวจทั้งใบแล้ว ออกเลขใบเสนอราคาได้"}</Tick>
      </>}
      paper={<QuotationSheet draft={draft} onChange={setDraft} wrong={new Set(problems.map(problem => problem.id))} isDesignFree={isDesignFree} issuerName={issuerName} word={word} />} />
    {dialog}
  </>;
}
