"use client";

import { use, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createPortal } from "react-dom";
import { primaryActionClass } from "@/components/action-link-styles";
import { formErrorClass } from "@/components/form-feedback";
import { withSuccessFeedback } from "@/lib/action-feedback";
import { signedMoney } from "@/lib/stock/bill-labels";
import { centsByPlace, placeLabel } from "@/lib/stock/unit-price";
import { attachBillFile, createBillDraft } from "../stock/bills/actions";
import { BillHeaderFields, BillLineFields, BillSumFields, cleanHeader, emptyLine, useBillForm, wireLines, type EditorSetup } from "../stock/bills/bill-fields";
import { EVIDENCE_RULE, isEvidenceFile, uploadEvidence } from "../stock/upload-evidence";
import { Section } from "./payment-section";

/** "แยกรายการสินค้า" in the record dialog: the bill page's own form, for the Project chosen beside it. It saves a draft bill and goes to its page to be checked and confirmed. */
export function BillDraftForm({ setupPromise, projectId, plotId, file, footer }: {
  setupPromise: Promise<EditorSetup>; projectId: string; plotId: string; file: File | null; footer: HTMLElement | null;
}) {
  const router = useRouter();
  const setup = use(setupPromise);
  const place = setup.canIssue ? { projectId, plotId } : { projectId: "", plotId: "" };
  const form = useBillForm(setup, { id: null, header: { supplierId: "", billNo: "", billDate: "", vatMode: "", invoiceVat: "" }, lines: [emptyLine("material", place.projectId, place.plotId)] });
  // Lines that went to the Project chosen before follow a new choice; a line sent somewhere else stays there.
  const [seen, setSeen] = useState(place);
  if (seen.projectId !== place.projectId || seen.plotId !== place.plotId) {
    setSeen(place);
    form.setRows(list => list.map(row => row.projectId === seen.projectId && row.plotId === seen.plotId ? { ...row, ...place } : row));
  }
  const [error, setError] = useState("");
  const [isLeaving, setIsLeaving] = useState(false);
  const [isPending, startTransition] = useTransition();
  // One id until a save succeeds: pressing again after a lost connection finds the saved draft instead of making a second one.
  const requestId = useRef("");
  const isBusy = isPending || isLeaving;

  async function attach(id: string, photo: File) {
    try {
      const path = await uploadEvidence(id, "bill", photo);
      return Boolean(path) && !(await attachBillFile({ id, path, requestId: crypto.randomUUID() }))?.error;
    } catch { return false; } // the draft is saved; its page says the photo is not
  }
  const save = () => startTransition(async () => {
    setError("");
    if (form.rows.length === 0) { setError("ยังไม่มีรายการสินค้า กด “เพิ่มสินค้า” ก่อนบันทึก"); return; }
    if (file && !isEvidenceFile(file)) { setError(EVIDENCE_RULE); return; }
    try {
      requestId.current ||= crypto.randomUUID();
      const saved = await createBillDraft({ requestId: requestId.current, header: cleanHeader(form.header), lines: wireLines(form.rows) });
      if ("error" in saved) { setError(saved.error); return; }
      const isAttached = !file || await attach(saved.id, file);
      setIsLeaving(true);
      router.push(withSuccessFeedback(`/stock/bills/${saved.id}${isAttached ? "" : "?photo=failed"}`, "stock_save_bill_draft"));
    } catch (cause) {
      if (cause && typeof cause === "object" && "digest" in cause) throw cause; // Next's redirect to the login page
      setError("บันทึกไม่สำเร็จ กรุณาตรวจอินเทอร์เน็ตแล้วกดบันทึกอีกครั้ง ระบบจะไม่บันทึกซ้ำ");
    }
  });

  const { sums, rows } = form;
  const places = sums ? centsByPlace(rows.map((row, index) => ({ kind: row.kind, projectId: row.projectId, cents: sums.lines[index] }))) : [];
  const placeName = (id: string) => placeLabel[id] ?? setup.projects.find(item => item.id === id)?.label ?? "โครงการ";
  return <>
    <fieldset disabled={isBusy} className="m-0 grid min-w-0 content-start gap-5 border-0 p-0">
      <Section title="บิลจากร้าน"><BillHeaderFields form={form} className="grid gap-3 min-[480px]:grid-cols-2 min-[1100px]:grid-cols-4" /></Section>
      <Section title="รายการสินค้า"><BillLineFields form={form} destination={place} /></Section>
      <Section title="ยอดเงิน"><BillSumFields form={form} /></Section>
    </fieldset>
    {footer && createPortal(<>
      {error && <p role="alert" className={`${formErrorClass} m-0 basis-full text-sm`}>{error}</p>}
      <div className="flex flex-wrap items-center gap-x-8 gap-y-1" aria-live="polite">
        <p className="m-0"><span className="block text-xs text-foreground/75">ยอดตามบิล</span><strong className="text-lg/[1.3] tabular-nums">{sums ? signedMoney(sums.total) : "-"}</strong></p>
        {places.length > 0 && <ul className="m-0 list-none p-0 text-xs">{places.map(item => <li key={item.place}>{placeName(item.place)} <strong className="font-semibold tabular-nums">{signedMoney(item.cents)}</strong></li>)}</ul>}
      </div>
      <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-2">
        <p className="m-0 max-w-72 text-xs text-foreground/75">ยอดจะขึ้นในค่าใช้จ่ายหลังยืนยันบิลในหน้าถัดไป</p>
        <button type="button" className={primaryActionClass} disabled={isBusy} onClick={save}>{isBusy ? "กำลังบันทึก…" : "บันทึกร่างบิล"}</button>
      </div></>, footer)}
  </>;
}
