"use client";

import { Suspense, useEffect, useId, useRef, useState, useTransition, type FormEvent } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { primaryActionClass, secondaryActionClass } from "@/components/action-link-styles";
import { useConfirm } from "@/components/confirm-dialog";
import { Drawer } from "@/components/drawer";
import { formErrorClass } from "@/components/form-feedback";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { signedMoney } from "@/lib/stock/bill-labels";
import { companyLabel, type CostGroup } from "@/lib/stock/cost-view";
import type { PaymentChoices } from "@/lib/stock/costs";
import { satangToBaht } from "@/lib/stock/opening-input";
import { bangkokToday, bahtToCents, netFor, paymentAmounts, vatFor, withholdingFor, type PaymentFields, type PaymentProblem, type WithholdingMode } from "@/lib/stock/payment-input";
import type { EditorSetup } from "@/app/(backoffice)/stock/bills/bill-fields";
import { FilePicker } from "@/app/(backoffice)/stock/file-picker";
import { EVIDENCE_RULE, isEvidenceFile, uploadEvidence } from "@/app/(backoffice)/stock/upload-evidence";
import { attachPaymentFile, recordPayment } from "./actions";
import { BillDraftForm } from "./bill-draft-form";
import { Section } from "./payment-section";
import { choiceClass, GroupPicker, SubTypeField } from "./sub-type-picker";

export type DrawerProject = { id: string; name: string; company: string; kind: string; plots: { id: string; name: string }[] };

const modes: { value: WithholdingMode; label: string; hint: string }[] = [
  { value: "deducted", label: "หักจากช่าง", hint: "ช่างได้ยอดหลังหัก" },
  { value: "company", label: "บริษัทออกให้", hint: "ช่างได้เต็มยอด" },
];
const payStates = [
  { isPaid: true, label: "จ่ายแล้ว", hint: "เงินออกไปแล้ว" },
  { isPaid: false, label: "รอจ่าย", hint: "ใส่วันที่จ่ายกับสลิปทีหลัง" },
];
const materialWays = [
  { isItems: false, label: "ใส่ยอดเดียว", hint: "รู้แค่ยอดรวม เช่น ซื้อทรายหน้างาน" },
  { isItems: true, label: "แยกรายการสินค้า", hint: "มีบิลร้านหลายรายการ หรือมีของเข้าคลัง" },
];
/** The papers round by hand, so a different figure is pointed out and never refused. */
const taxHint = (typed: string | null, computed: string, rate: string) =>
  !typed || !computed ? "พิมพ์ตามเอกสาร หรือกดปุ่มให้คิดจากยอดเงิน" : typed === computed ? `ตรงกับ ${rate}` : `${rate} คือ ${signedMoney(computed)} ถ้าเอกสารเขียนยอดนี้จริงบันทึกได้เลย`;

export function PaymentDrawer({ projectId, projects, choices, billSetup, today }: { projectId: string; projects: DrawerProject[]; choices: PaymentChoices; billSetup: Promise<EditorSetup>; today: string }) {
  const id = useId();
  const form = useRef<HTMLFormElement>(null);
  const blank: PaymentFields = {
    projectId: projects.some(item => item.id === projectId) ? projectId : projects.length === 1 ? projects[0].id : "", plotId: "", categoryId: "", payee: "", detail: "",
    claimedOn: today, isPaid: true, paidOn: "", amount: "", hasVat: false, vat: "", mode: "none", withheld: "", taxBillCompany: "",
  };
  const [fields, setFields] = useState(blank);
  const [group, setGroup] = useState<CostGroup>("labour");
  const [file, setFile] = useState<File | null>(null);
  const [isItemsPicked, setIsItemsPicked] = useState(false);
  const [hasOpenedItems, setHasOpenedItems] = useState(false); // stays mounted from then on, so typed lines survive a look at the other form
  const [billFooter, setBillFooter] = useState<HTMLElement | null>(null);
  const isItems = group === "material" && isItemsPicked;
  const [problem, setProblem] = useState<{ field?: PaymentProblem["field"]; error: string } | null>(null);
  const [unattached, setUnattached] = useState<string | null>(null); // a payment that saved while its photo did not
  // One id until a save succeeds: pressing again after a lost connection finds the saved payment instead of making a second one.
  const requestId = useRef("");
  const [isPending, startTransition] = useTransition();
  const { confirm, confirmDialog } = useConfirm();
  // The fields are disabled while saving and a disabled field cannot take focus, so the target waits for the save to end.
  const [focusOn, setFocusOn] = useState<{ name: string } | null>(null);
  useEffect(() => {
    if (focusOn && !isPending) (document.getElementById(`${id}-${focusOn.name}`) ?? document.getElementById(`${id}-error`))?.focus();
  }, [focusOn, isPending, id]);

  const project = projects.find(item => item.id === fields.projectId);
  const amountCents = bahtToCents(fields.amount);
  const hasWithholding = fields.mode !== "none";
  const withheldCents = hasWithholding ? bahtToCents(fields.withheld) : "0";
  const vatCents = fields.hasVat ? bahtToCents(fields.vat) : "0";
  const computedTax = amountCents ? withholdingFor(fields.mode, amountCents) : "";
  const computedVat = amountCents ? vatFor(fields.mode, amountCents, withheldCents ?? "0") : "";
  const net = amountCents && withheldCents !== null && vatCents !== null ? netFor(fields.mode, amountCents, withheldCents, vatCents) : null;

  function set(patch: Partial<PaymentFields>) {
    setFields(current => ({ ...current, ...patch }));
    if (problem?.field && problem.field in patch) setProblem(null);
  }
  function show(next: { field?: PaymentProblem["field"]; error: string }) {
    setProblem(next);
    setFocusOn({ name: next.field ?? "error" });
  }

  async function save(isNext: boolean) {
    // Read the day now: the page may have been open since yesterday.
    const found = paymentAmounts(fields, bangkokToday());
    if ("error" in found) { show(found); return; }
    if (file && !isEvidenceFile(file)) { show({ error: EVIDENCE_RULE }); return; }
    setProblem(null);
    requestId.current ||= crypto.randomUUID();
    let result = await recordPayment({ fields, requestId: requestId.current, isDuplicateOk: false });
    if ("error" in result && result.isDuplicate) {
      const isSure = await confirm({
        title: "มีรายการนี้อยู่แล้ว", description: `โครงการนี้มีรายจ่ายให้ ${fields.payee.trim()} วันที่เบิกและยอดเดียวกันอยู่แล้ว ถ้าเป็นคนละรายการกันจริงให้บันทึกต่อ`,
        confirmLabel: "บันทึกเป็นอีกรายการ", cancelLabel: "กลับไปตรวจ", isDestructive: false,
      });
      if (!isSure) return;
      result = await recordPayment({ fields, requestId: requestId.current, isDuplicateOk: true });
    }
    if ("error" in result) { show(result); return; }
    requestId.current = "";
    const isAttached = !file || await attach(result.id, file);
    toast.success("บันทึกค่าใช้จ่ายแล้ว");
    setUnattached(isAttached ? null : result.id);
    // The next row is usually the same site, day and kind of work, so only what differs is cleared.
    setFields(current => ({ ...blank, projectId: current.projectId, plotId: current.plotId, claimedOn: current.claimedOn, ...(isNext && { categoryId: current.categoryId, isPaid: current.isPaid, hasVat: current.hasVat, mode: current.mode }) }));
    setFile(null);
    if (isNext || !isAttached) setFocusOn({ name: isAttached ? "payee" : "unattached" });
    else form.current?.closest("dialog")?.close();
  }
  async function attach(paymentId: string, photo: File) {
    try {
      const path = await uploadEvidence(paymentId, "payment", photo);
      return Boolean(path) && !(await attachPaymentFile({ id: paymentId, path, requestId: crypto.randomUUID() })).error;
    } catch { return false; } // the payment is saved; the message below says the photo is not
  }
  const run = (isNext: boolean) => startTransition(async () => {
    setFocusOn(null);
    try { await save(isNext); } catch (cause) {
      if (cause && typeof cause === "object" && "digest" in cause) throw cause; // Next's redirect to the login page
      show({ error: "บันทึกไม่สำเร็จ กรุณาตรวจอินเทอร์เน็ตแล้วกดบันทึกอีกครั้ง ระบบจะไม่บันทึกซ้ำ" });
    }
  });
  function onSubmit(event: FormEvent) { event.preventDefault(); if (!isItems) run(false); }

  const field = (name: keyof PaymentFields) => ({ id: `${id}-${name}`, "aria-invalid": problem?.field === name || undefined, "aria-describedby": problem?.field === name ? `${id}-error` : undefined });
  const label = "grid min-w-0 content-start gap-1 text-sm font-medium";
  const tick = "flex min-h-(--tap-min) items-center gap-2 font-medium";
  const column = "grid min-w-0 content-start gap-5";
  const pair = "grid grid-cols-2 gap-3 max-[520px]:grid-cols-1";

  return <Drawer name="record" title="บันทึกค่าใช้จ่าย" isWide trigger={<button type="button" className={primaryActionClass}>บันทึกค่าใช้จ่าย</button>}
    footer={isItems ? <div ref={setBillFooter} className="flex w-full flex-wrap items-center justify-between gap-3" /> : <div className="flex w-full flex-wrap items-center justify-between gap-3">
      {problem && <p id={`${id}-error`} role="alert" tabIndex={-1} className={`${formErrorClass} m-0 basis-full text-sm`}>{problem.error}</p>}
      <p className="m-0" aria-live="polite"><span className="block text-xs text-foreground/75">{fields.isPaid ? "จ่ายจริง" : "ยอดที่ต้องจ่าย"}</span><strong className="text-lg/[1.3] tabular-nums">{net ? signedMoney(net) : "-"}</strong></p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={secondaryActionClass} disabled={isPending} onClick={() => run(true)}>บันทึกแล้วคีย์ต่อ</button>
        <button type="submit" form={id} className={primaryActionClass} disabled={isPending}>{isPending ? "กำลังบันทึก…" : "บันทึกค่าใช้จ่าย"}</button>
      </div></div>}>
    <form id={id} ref={form} onSubmit={onSubmit} noValidate>
      <fieldset disabled={isPending} className="m-0 grid min-w-0 gap-5 border-0 p-0 text-sm">
        {unattached && <p id={`${id}-unattached`} tabIndex={-1} role="alert" className={`${formErrorClass} m-0`}>บันทึกรายการแล้ว แต่แนบรูปไม่สำเร็จ <Link href={`/costs/payments/${unattached}`} prefetch={false}>เปิดรายการเพื่อแนบรูปอีกครั้ง</Link></p>}
        <div className="grid min-w-0 gap-5 md:gap-x-10 md:max-[1099px]:grid-cols-2 min-[1100px]:grid-cols-3">
        <div className={`${column} max-md:[&>section:last-child]:border-b ${isItems ? "md:max-[1099px]:col-span-2 md:max-[1099px]:[&>section:last-child]:border-b" : "md:max-[1099px]:row-span-2"}`}>
        <Section title="โครงการ">
          <div className={`${pair} min-[1100px]:grid-cols-1`}>
            <label className={label}>โครงการ<NativeSelect {...field("projectId")} wrapperClassName="w-full" value={fields.projectId} onChange={event => set({ projectId: event.target.value, plotId: "" })}>
              <option value="">เลือกโครงการ</option>{projects.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</NativeSelect></label>
            <label className={label}>แปลงที่<NativeSelect {...field("plotId")} wrapperClassName="w-full" value={fields.plotId} disabled={!project?.plots.length} onChange={event => set({ plotId: event.target.value })}>
              <option value="">{project && !project.plots.length ? "โครงการนี้ไม่มีแปลง" : "ไม่ระบุแปลง"}</option>{project?.plots.map(plot => <option key={plot.id} value={plot.id}>{plot.name}</option>)}</NativeSelect></label>
          </div>
          {project && <p className="m-0">{project.kind ? <>บริษัท <strong className="font-semibold">{project.company}</strong> ประเภท <strong className="font-semibold">{project.kind}</strong></>
            : <>ยังไม่ได้ระบุบริษัทและประเภท <Link href={`/stock/projects/${project.id}`} prefetch={false}>ไปตั้งที่หน้าไซต์ก่อสร้าง</Link></>}</p>}
        </Section>
        <Section title="จ่ายค่าอะไร">
          <GroupPicker group={group} onChange={next => { setGroup(next); set({ categoryId: "" }); }} />
          {!isItems && <SubTypeField key={group} id={`${id}-categoryId`} subTypes={choices.sub_types} group={group} value={fields.categoryId}
            isInvalid={problem?.field === "categoryId"} errorId={`${id}-error`} onChange={categoryId => set({ categoryId })} />}
          {group === "material" && <div role="radiogroup" aria-labelledby={`${id}-way`} className="grid gap-2">
            <span id={`${id}-way`} className="-mb-1 font-medium">บันทึกแบบไหน</span>
            {materialWays.map(item => <label key={item.label} className={`${choiceClass} flex gap-3 rounded-sm px-3 py-2`}>
              <input type="radio" className="mt-1 size-4 shrink-0 accent-primary" name={`${id}-items`} checked={isItems === item.isItems}
                onChange={() => { setIsItemsPicked(item.isItems); setProblem(null); if (item.isItems) setHasOpenedItems(true); }} />
              <span><span className="block font-semibold">{item.label}</span><span className="block text-xs font-normal">{item.hint}</span></span></label>)}
          </div>}
        </Section>
        {isItems && <Section title="แนบรูปบิล"><div className="flex flex-wrap items-center gap-x-3 gap-y-1"><FilePicker name="แนบรูปบิล" file={file} onPick={setFile} />
          <span className="min-w-0 flex-1 text-xs text-foreground/75">ถ้ามีหลายไฟล์ เพิ่มต่อได้ในหน้าบิล</span></div></Section>}
        </div>
        {hasOpenedItems && <div hidden={!isItems} className="min-w-0 md:max-[1099px]:col-span-2 min-[1100px]:col-span-2 min-[1100px]:-ml-5 min-[1100px]:border-l min-[1100px]:pl-5">
          <Suspense fallback={<p className="m-0" role="status">กำลังโหลดรายการสินค้า…</p>}>
            <BillDraftForm setupPromise={billSetup} projectId={fields.projectId} plotId={fields.plotId} file={file} footer={isItems ? billFooter : null} /></Suspense></div>}
        {!isItems && <>
        <div className={`${column} max-[1099px]:[&>section:last-child]:border-b md:-ml-5 md:border-l md:pl-5`}>
        <Section title="จ่ายให้ใคร เมื่อไหร่">
          <div className={pair}>
            <label className={label}>จ่าย<Input {...field("payee")} list={`${id}-payees`} maxLength={200} autoComplete="off" value={fields.payee} onChange={event => set({ payee: event.target.value })} />
              <datalist id={`${id}-payees`}>{choices.payees.map(name => <option key={name} value={name} />)}</datalist></label>
            <label className={label}>รายละเอียด<Input {...field("detail")} maxLength={500} autoComplete="off" value={fields.detail} onChange={event => set({ detail: event.target.value })} /></label>
          </div>
          <div role="radiogroup" aria-label="จ่ายเงินแล้วหรือยัง" className="grid grid-cols-2 gap-2">
            {payStates.map(item => <label key={item.label} className={`${choiceClass} rounded-sm px-3 py-2`}><input type="radio" className="sr-only" name={`${id}-paid`} checked={fields.isPaid === item.isPaid}
              onChange={() => set({ isPaid: item.isPaid, paidOn: "" })} /><span className="block font-semibold">{item.label}</span><span className="block text-xs font-normal">{item.hint}</span></label>)}
          </div>
          <div className={pair}>
            <label className={label}>วันที่เบิก<Input {...field("claimedOn")} type="date" value={fields.claimedOn} onChange={event => set({ claimedOn: event.target.value })} /></label>
            {fields.isPaid && <label className={label}>วันที่จ่าย (ใส่ถ้าไม่ใช่วันที่เบิก)<Input {...field("paidOn")} type="date" max={today} value={fields.paidOn} onChange={event => set({ paidOn: event.target.value })} /></label>}
          </div>
        </Section>
        <Section title="เอกสาร">
          <div className={pair}>
            <label className={label}>มีบิลภาษี ออกในชื่อ<NativeSelect {...field("taxBillCompany")} wrapperClassName="w-full" value={fields.taxBillCompany} onChange={event => set({ taxBillCompany: event.target.value })}>
              <option value="">ไม่มีบิลภาษี</option>{Object.entries(companyLabel).map(([code, name]) => <option key={code} value={code}>{name}</option>)}</NativeSelect></label>
            <div className={label}><span aria-hidden="true">แนบรูปบิลหรือสลิป</span><FilePicker name="แนบรูปบิลหรือสลิป" file={file} onPick={setFile} /></div>
          </div>
        </Section>
        </div>
        <div className={`${column} md:-ml-5 md:border-l md:pl-5`}>
        <Section title="ยอดเงิน">
          <label className={label}>ยอดเงินก่อน VAT<Input {...field("amount")} inputMode="decimal" autoComplete="off" className="text-end font-semibold tabular-nums" value={fields.amount}
            onChange={event => set({ amount: event.target.value })} onBlur={() => { if (amountCents) set({ amount: signedMoney(amountCents) }); }} /></label>
          <div className="grid gap-1">
            <label className={tick}><input type="checkbox" checked={fields.hasVat} onChange={event => set({ hasVat: event.target.checked, vat: "" })} />มี VAT</label>
            <div className="flex gap-2">
              <Input {...field("vat")} aria-label="จำนวน VAT" disabled={!fields.hasVat} inputMode="decimal" autoComplete="off" className="min-w-0 flex-1 text-end tabular-nums" value={fields.vat} onChange={event => set({ vat: event.target.value })} />
              <button type="button" className={secondaryActionClass} disabled={!fields.hasVat || !amountCents} onClick={() => set({ vat: satangToBaht(computedVat) })}>คิด 7%</button>
            </div>
            {fields.hasVat && <p className="m-0 text-xs text-foreground/75">{taxHint(vatCents, computedVat, "7%")}</p>}
            {fields.hasVat && !fields.taxBillCompany && <p className="m-0 text-xs font-medium">ยังไม่ได้เลือกชื่อใน “มีบิลภาษี” ถ้าไม่มีใบกำกับภาษีบริษัทขอคืน VAT ไม่ได้</p>}
          </div>
          <div className="grid gap-1">
            <label className={tick}><input type="checkbox" checked={hasWithholding} onChange={event => set({ mode: event.target.checked ? "deducted" : "none", withheld: "" })} />หักภาษี ณ ที่จ่าย</label>
            {hasWithholding && <div role="radiogroup" aria-label="ใครออกภาษีที่หัก" className="mb-1 grid grid-cols-2 gap-2">
              {modes.map(item => <label key={item.value} className={`${choiceClass} rounded-sm px-3 py-2`}><input type="radio" className="sr-only" name={`${id}-mode`} checked={fields.mode === item.value}
                onChange={() => set({ mode: item.value })} /><span className="block font-semibold">{item.label}</span><span className="block text-xs font-normal">{item.hint}</span></label>)}
            </div>}
            <div className="flex gap-2">
              <Input {...field("withheld")} aria-label="ภาษีที่หักไว้" disabled={!hasWithholding} inputMode="decimal" autoComplete="off" className="min-w-0 flex-1 text-end tabular-nums" value={fields.withheld} onChange={event => set({ withheld: event.target.value })} />
              <button type="button" className={secondaryActionClass} disabled={!hasWithholding || !amountCents} onClick={() => set({ withheld: satangToBaht(computedTax) })}>คิด 3%</button>
            </div>
            {hasWithholding && <p className="m-0 text-xs text-foreground/75">{taxHint(withheldCents, computedTax, "3%")}</p>}
          </div>
        </Section>
        </div>
        </>}
        </div>
      </fieldset>
    </form>
    {confirmDialog}
  </Drawer>;
}
