"use client";

import { useRef, useState } from "react";
import type { ActionState } from "@/app/(backoffice)/walkin/action-form";
import { noticeClass } from "@/components/notice";
import { NativeSelect } from "@/components/ui/native-select";
import type { AgreementDetail } from "@/lib/sales/agreement-models";
import { acceptedQuotations, blanksBeforeLock, changeQuotation, contractInput, contractProblems, contractSchedule, percentSum, followCustomer, startContract } from "@/lib/sales/contract-draft";
import { newerCustomer } from "@/lib/sales/paper-customer";
import type { ContractPaper } from "@/lib/sales/contract-paper";
import type { SalesCase } from "@/lib/sales/models";
import { formatMoney } from "@/lib/sales/money";
import type { PanelSource } from "../../documents/[id]/paper-word";
import { PhotoContractContent } from "../../documents/[id]/photo-contract-content";
import { contractPlaces } from "./contract-draft-places";
import { goToPlace } from "./contract-places";
import { PaperForm } from "./paper-form";
import { MissingPlaces } from "./paper-frame";
import { usePaperPanels, type Panel } from "./use-paper-panels";

/** A draft of the construction contract, typed on the printed contract itself (ADR 0096). */
export function ContractWizard({ sale, agreement, draftId, creditCents: receivedDesignFee = "0", isDesignFree, contractDefaults, panels, action }: {
  sale: SalesCase; agreement: AgreementDetail; draftId?: string; creditCents?: string; isDesignFree?: boolean; contractDefaults?: Partial<ContractPaper>;
  panels: Partial<Record<PanelSource, Panel>>; action: (state: ActionState, data: FormData) => Promise<ActionState>;
}) {
  const saved = agreement.documents.find(document => document.id === draftId && document.state === "draft"), quotations = acceptedQuotations(agreement);
  const [quotationId, setQuotationId] = useState(saved?.parent_id ?? quotations[0]?.id ?? "");
  const quotation = quotations.find(document => document.id === quotationId);
  const [corrected] = useState(() => newerCustomer(sale, saved)), hasCorrection = Object.keys(corrected).length > 0;
  const [start] = useState(() => ({ draft: startContract(sale, quotation, saved, contractDefaults), quotationId }));
  const [draft, setDraft] = useState(() => followCustomer(start.draft, corrected));
  const paper = useRef<HTMLDivElement>(null);
  const { word, source, dialog } = usePaperPanels({ paper, panels, next: "กดบันทึกร่างสัญญาเพื่อเก็บค่าใหม่", redone: { sales_issue_quotation: "ออกใบเสนอราคาฉบับใหม่แล้ว แนบหลักฐานที่ลูกค้ายอมรับต่อได้เลย" } });
  function takeQuotation(id: string) {
    setDraft(changeQuotation(draft, sale, quotation, quotations.find(document => document.id === id), !!saved));
    setQuotationId(id);
  }
  // A quotation accepted in the panel over this page is the one the contract follows from then on.
  const [known, setKnown] = useState(() => quotations.map(document => document.id));
  const accepted = quotations.find(document => !known.includes(document.id));
  if (accepted) { setKnown(quotations.map(document => document.id)); takeQuotation(accepted.id); }

  if (!quotations.length) return <p className={noticeClass} role="status">ต้องมีใบเสนอราคาที่ระบุราคาและลูกค้ายอมรับก่อนเตรียมสัญญา</p>;
  const total = quotation?.payload.total_cents ?? "0", isFeeSeparate = quotation?.payload.design_fee_separate === true, credit = isFeeSeparate ? "0" : receivedDesignFee;
  const problems = [...(quotation ? [] : [{ id: "contract-quotation", label: "ใบเสนอราคา", why: "เลือกใบเสนอราคาที่ลูกค้ายอมรับ" }]), ...contractProblems(draft, total, credit)];
  const wrong = new Set(problems.map(problem => problem.id)), blanks = blanksBeforeLock(draft).filter(blank => !wrong.has(blank.id)), sum = percentSum(draft.rows);
  const nameOf = (document: (typeof quotations)[number]) => `${document.number ?? "ใบเสนอราคา"} ฉบับที่ ${document.revision}`;
  return <>
    <PaperForm action={action} label="บันทึกร่างสัญญา" paperRef={paper} isDirty={JSON.stringify(start) !== JSON.stringify({ draft, quotationId })}
      stop={problems[0] ? { why: problems[0].why, onGo: () => goToPlace(problems[0].id) } : null}
      title={`${isFeeSeparate ? "ค่าก่อสร้าง" : "ราคารวมค่าออกแบบ"} ${formatMoney(total)} บาท`} note={blanks.length ? "บันทึกร่างไว้ก่อนได้ แต่ยังล็อกและออกเลขไม่ได้" : "บันทึกแล้วไปล็อกและออกเลขสัญญาต่อได้"}
      sources={[{ name: "คู่สัญญา วันที่ งวดงาน ข้อสัญญา" }, source("ราคาและแบบบ้าน", "sale", "price"), ...(isFeeSeparate ? [] : [source("ค่าออกแบบที่รับแล้ว", "paid", "design_fee")])]}
      side={<>
        {hasCorrection && <p className={noticeClass} role="status">ข้อมูลลูกค้าถูกแก้หลังบันทึกร่างนี้ ใส่ค่าใหม่ให้แล้ว กดบันทึกร่างสัญญาเพื่อเก็บ</p>}
        <input type="hidden" name="quotation_id" value={quotationId} /><input type="hidden" name="contract_input" value={JSON.stringify(contractInput(draft))} />
        {quotations.length > 1 || !quotation ? <label className="grid gap-1">ใบเสนอราคาที่ลูกค้ายอมรับ<NativeSelect id="contract-quotation" wrapperClassName="w-full" className="pr-9!" value={quotationId} onChange={event => takeQuotation(event.target.value)}>
          {!quotation && <option value="">เลือกใบเสนอราคา</option>}{quotations.map(document => <option key={document.id} value={document.id}>{nameOf(document)} {formatMoney(document.payload.total_cents!)} บาท</option>)}</NativeSelect></label>
          : <p className="m-0 text-muted-foreground">ตามใบเสนอราคา {nameOf(quotation)} ที่ลูกค้ายอมรับ</p>}
        <p className="m-0 text-muted-foreground">ชื่อ เบอร์โทร และที่อยู่ผู้ว่าจ้างจะบันทึกกลับไปที่ข้อมูลลูกค้าของโครงการด้วย</p>
        <MissingPlaces places={[...problems, ...blanks].map(({ id, label }) => ({ id, label, onGo: () => goToPlace(id) }))} note="ต้องครบก่อนล็อกและออกเลขสัญญา" />
        <p className={sum === 100 ? "m-0 text-muted-foreground" : "m-0 text-warn-ink"} aria-live="polite">สัดส่วนทุกงวดรวม {sum}% จาก 100%</p>
      </>}
      paper={<PhotoContractContent edit={contractPlaces(draft, setDraft, wrong, new Set(blanks.map(blank => blank.id)))} word={word}
        payload={{ ...quotation?.payload, customer: draft.customer, start_date: draft.startDate, contract_paper: draft.paper, contract_text: undefined, design_fee_free: isFeeSeparate && isDesignFree,
          total_cents: total, credit_cents: credit, schedule: contractSchedule(draft, total, credit) }} />} />
    {dialog}
  </>;
}
