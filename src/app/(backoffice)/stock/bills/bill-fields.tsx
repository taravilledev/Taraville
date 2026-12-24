"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import { Plus, Trash2 } from "lucide-react";
import { formHintClass } from "@/components/form-card";
import { noticeClass } from "@/components/notice";
import { secondaryActionClass } from "@/components/action-link-styles";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { parseMoney } from "@/lib/sales/money";
import { signedMoney, vatModeLabel } from "@/lib/stock/bill-labels";
import { formatThaiDate, satangToBaht } from "@/lib/stock/opening-input";
import { bangkokToday } from "@/lib/stock/payment-input";
import { billAmounts, billVat, lineSatang, parseUnitPrice } from "@/lib/stock/unit-price";
import { lookupSupplier } from "./actions";

type Mode = "none" | "included" | "added";
export type EditorProject = { id: string; label: string; cancelled: boolean; plots: { id: string; name: string }[] };
export type EditorLine = {
  kind: "material" | "expense" | "discount"; productId: string; categoryId: string; quantity: string; price: string; discount: string;
  projectId: string; plotId: string; posting?: string | null; lineId?: string; label?: string;
};
export type EditorSetup = {
  suppliers: { id: string; name: string }[];
  products: { id: string; name: string; unit: string; decimals: number }[];
  categories: { id: string; label: string }[];
  projects: EditorProject[];
  canIssue: boolean; isExecutive: boolean; cutoverDate: string | null; rateBp: number;
};
export type EditorHeader = { supplierId: string; billNo: string; billDate: string; vatMode: string; invoiceVat: string };
export type EditorBill = { id: string | null; header: EditorHeader; lines: EditorLine[] };
export type Row = EditorLine & { key: number };
type Lookup = Awaited<ReturnType<typeof lookupSupplier>>;
export type BillForm = ReturnType<typeof useBillForm>;

const toCents = (baht: string) => { try { return parseMoney(baht); } catch { return null; } };
export const emptyLine = (kind: EditorLine["kind"], projectId: string, plotId = ""): EditorLine => ({ kind, productId: "", categoryId: "", quantity: "1", price: "", discount: "", projectId, plotId });
/** A bill without VAT has no VAT figure, whatever was typed before the mode changed. */
export const cleanHeader = (header: EditorHeader) => ({ ...header, invoiceVat: header.vatMode === "included" || header.vatMode === "added" ? header.invoiceVat : "" });
/** The lines as the save action takes them. */
export const wireLines = (list: EditorLine[]) => list.map(({ kind, productId, categoryId, quantity, price, discount, projectId, plotId }) =>
  ({ kind, productId, categoryId, quantity, price, discount, projectId, plotId }));

const lineAmount = (row: Row) => {
  if (row.kind === "discount") { const cents = toCents(row.discount); return cents ? `-${cents}` : null; }
  const price = parseUnitPrice(row.price);
  return price === null ? null : lineSatang(row.quantity, price);
};

/** The state of one bill being typed, for the bill page and the record dialog. */
export function useBillForm(setup: EditorSetup, bill: EditorBill) {
  const next = useRef(bill.lines.length);
  const [header, setHeader] = useState(bill.header);
  const [rows, setRows] = useState<Row[]>(() => bill.lines.map((line, key) => ({ ...line, key })));
  const [lookup, setLookup] = useState<Lookup>({ vatDefault: null, duplicates: [] });
  const [looked, setLooked] = useState(false);
  const [, startLookup] = useTransition();
  const set = (patch: Partial<EditorHeader>) => setHeader(current => ({ ...current, ...patch }));

  // Supplier and bill number lookups: the VAT default (ADR 0069) and a duplicate warning. Read-only server action.
  useEffect(() => {
    if (!header.supplierId) return;
    const timer = setTimeout(() => startLookup(async () => {
      const found = await lookupSupplier({ supplierId: header.supplierId, billNo: header.billNo });
      setLookup(found); setLooked(true);
      // Read the mode now: one chosen while the lookup ran must stay.
      const last = found.vatDefault;
      if (!bill.id && last) setHeader(current => current.vatMode ? current : { ...current, vatMode: last.vat_mode });
    }), 400);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a supplier or number change should look again
  }, [header.supplierId, header.billNo]);

  const vatMode = header.vatMode === "included" || header.vatMode === "added" ? header.vatMode : null;
  const amounts = rows.map(lineAmount);
  const known = rows.length > 0 && amounts.every(amount => amount !== null) ? rows.map((row, index) => ({ kind: row.kind, cents: amounts[index] as string })) : null;
  const invoiceVat = vatMode ? toCents(header.invoiceVat) : "0";
  return {
    setup, header, set, rows, setRows, lookup, vatMode, amounts,
    pickSupplier: (supplierId: string) => { setLooked(false); set({ supplierId }); },
    hasNoHistory: looked && Boolean(header.supplierId) && !lookup.vatDefault,
    change: (key: number, patch: Partial<EditorLine>) => setRows(list => list.map(row => row.key === key ? { ...row, ...patch } : row)),
    add: (line: EditorLine) => setRows(list => [...list, { ...line, key: next.current++ }]),
    remove: (key: number) => setRows(list => list.filter(row => row.key !== key)),
    computedVat: vatMode && known ? billVat(vatMode, setup.rateBp, known.map(line => line.cents)) : null,
    /** Null until every line has an amount and the VAT is known. */
    sums: known && header.vatMode && invoiceVat !== null ? billAmounts(vatMode ?? "none", setup.rateBp, invoiceVat, known) : null,
  };
}

export function BillHeaderFields({ form, className }: { form: BillForm; className?: string }) {
  const id = useId();
  const { header, set, setup, lookup } = form;
  const last = lookup.vatDefault;
  const vatNote = !header.vatMode || !last ? null : header.vatMode !== last.vat_mode
    ? `ไม่ตรงกับบิลก่อนๆ ของผู้ขายนี้ (ปกติ “${vatModeLabel[last.vat_mode]}” ในบิล ${last.number} วันที่ ${formatThaiDate(last.bill_date)}) ตรวจหัวบิลอีกครั้ง ถ้าถูกแล้วบันทึกต่อได้`
    : `เลือก VAT ให้ตามบิลล่าสุดของผู้ขายนี้ (${last.number} วันที่ ${formatThaiDate(last.bill_date)}) เปลี่ยนได้ถ้าหัวบิลใบนี้ต่างไป`;
  return <div className="grid gap-2">
    <div className={className}>
      <Field><FieldLabel htmlFor={`${id}-supplier`}>ผู้ขาย *</FieldLabel>
        <NativeSelect id={`${id}-supplier`} wrapperClassName="w-full" value={header.supplierId} onChange={event => form.pickSupplier(event.target.value)}>
          <option value="">เลือกผู้ขาย</option>
          {setup.suppliers.map(supplier => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}
        </NativeSelect></Field>
      <Field><FieldLabel htmlFor={`${id}-no`}>เลขที่บิลของผู้ขาย *</FieldLabel>
        <Input id={`${id}-no`} maxLength={100} autoComplete="off" value={header.billNo} onChange={event => set({ billNo: event.target.value })} /></Field>
      <Field><FieldLabel htmlFor={`${id}-date`}>วันที่บิล *</FieldLabel>
        <Input id={`${id}-date`} type="date" max={bangkokToday()} value={header.billDate} onChange={event => set({ billDate: event.target.value })} /></Field>
      <Field><FieldLabel htmlFor={`${id}-vat`}>VAT ในบิล *</FieldLabel>
        <NativeSelect id={`${id}-vat`} wrapperClassName="w-full" value={header.vatMode} onChange={event => set({ vatMode: event.target.value })}>
          <option value="">เลือก VAT</option>
          {(Object.keys(vatModeLabel) as Mode[]).map(mode => <option key={mode} value={mode}>{vatModeLabel[mode]}</option>)}
        </NativeSelect></Field>
    </div>
    {lookup.duplicates.length > 0 && <p className={`${noticeClass} m-0`}>เลขบิลนี้เคยบันทึกแล้ว: {lookup.duplicates.map(item =>
      `${item.number} จากผู้ขายเดียวกัน วันที่ ${formatThaiDate(item.bill_date)}${item.total_cents ? ` ยอด ${signedMoney(item.total_cents)} บาท` : ""}`).join(", ")}</p>}
    {vatNote && <p className={`${formHintClass} m-0`}>{vatNote}</p>}
    {form.hasNoHistory && <p className={`${formHintClass} m-0`}>ผู้ขายนี้ยังไม่มีบิลในระบบ เลือก VAT ตามหัวบิล แล้วครั้งต่อไประบบจะเลือกให้</p>}
  </div>;
}

const lineGrid = "grid gap-2 md:grid-cols-[minmax(0,1fr)_5rem_6.5rem_minmax(0,13rem)_5.5rem_auto] max-md:grid-cols-2";

/** The lines of a bill. `destination` is where a new line goes. On a phone each line is a small block instead of a row. */
export function BillLineFields({ form, destination }: { form: BillForm; destination: { projectId: string; plotId: string } }) {
  const { setup, rows, change, amounts } = form;
  const projectById = new Map(setup.projects.map(project => [project.id, project]));
  const start = setup.canIssue ? destination : { projectId: "", plotId: "" };
  const add = (kind: EditorLine["kind"]) => form.add(emptyLine(kind, start.projectId, start.plotId));
  return <div className="grid min-w-0 gap-3 text-sm">
    {!setup.canIssue && <p className={`${formHintClass} m-0`}>เลือกได้แค่เข้าคลัง เพราะส่งตรงหน้างานต้องมีสิทธิ์ “เบิกสินค้า”</p>}
    {rows.length > 0 && <div className={`${lineGrid} text-xs text-foreground/75 max-md:hidden`} aria-hidden="true">
      <span>รายการ</span><span className="text-end">จำนวน</span><span className="text-end">ราคา/หน่วย</span><span>ของไปที่ไหน</span><span className="text-end">รวม</span><span className="w-(--tap-min)" /></div>}
    {rows.length > 0 && <ul className="m-0 grid list-none gap-2 p-0 max-md:gap-0" aria-label="รายการในบิล">{rows.map((row, index) => {
      const project = projectById.get(row.projectId);
      const unit = setup.products.find(item => item.id === row.productId)?.unit;
      const amount = amounts[index];
      const price = "text-end tabular-nums";
      return <li key={row.key} className={`${lineGrid} items-start max-md:border-b max-md:py-3`}>
        <div className="max-md:col-span-2">{row.kind === "material" ? <NativeSelect aria-label="สินค้า" wrapperClassName="w-full" value={row.productId} onChange={event => change(row.key, { productId: event.target.value })}>
          <option value="">เลือกสินค้า</option>{setup.products.map(item => <option key={item.id} value={item.id}>{item.name} ({item.unit})</option>)}</NativeSelect>
          : row.kind === "expense" ? <NativeSelect aria-label="หมวดค่าใช้จ่าย" wrapperClassName="w-full" value={row.categoryId} onChange={event => change(row.key, { categoryId: event.target.value })}>
            <option value="">เลือกหมวดค่าใช้จ่าย</option>{setup.categories.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}</NativeSelect>
            : <span className="flex min-h-(--control-h) items-center font-medium">ส่วนลด</span>}</div>
        {row.kind === "discount"
          ? <Input aria-label="ยอดส่วนลด (บาท)" inputMode="decimal" autoComplete="off" placeholder="ยอดส่วนลด" className={`${price} md:col-span-2`} value={row.discount} onChange={event => change(row.key, { discount: event.target.value })} />
          : <><label className="grid gap-1"><span className="text-xs text-foreground/75 md:hidden" aria-hidden="true">จำนวน{unit && ` (${unit})`}</span><Input aria-label={unit ? `จำนวน (${unit})` : "จำนวน"} inputMode="decimal" autoComplete="off" className={price} value={row.quantity} onFocus={event => event.target.select()} onChange={event => change(row.key, { quantity: event.target.value })} /></label>
            <label className="grid gap-1"><span className="text-xs text-foreground/75 md:hidden" aria-hidden="true">ราคาต่อหน่วย</span><Input aria-label="ราคาต่อหน่วย" inputMode="decimal" autoComplete="off" className={price} value={row.price} onChange={event => change(row.key, { price: event.target.value })} /></label></>}
        <div className="grid gap-2 max-md:col-span-2"><NativeSelect aria-label="ของไปที่ไหน" wrapperClassName="w-full" value={row.projectId} onChange={event => change(row.key, { projectId: event.target.value, plotId: "" })}>
          <option value="">{row.kind === "material" ? "เข้าคลัง" : "คลัง"}</option>
          {setup.canIssue && setup.projects.map(item => <option key={item.id} value={item.id}>{item.label}{item.cancelled ? " (ยกเลิกแล้ว)" : ""}</option>)}
          {!setup.canIssue && project && <option value={project.id}>{project.label}</option>}
        </NativeSelect>
          {project && project.plots.length > 0 && <NativeSelect aria-label="แปลง" wrapperClassName="w-full" value={row.plotId} onChange={event => change(row.key, { plotId: event.target.value })}>
            <option value="">ไม่ระบุแปลง</option>{project.plots.map(plot => <option key={plot.id} value={plot.id}>{plot.name}</option>)}</NativeSelect>}</div>
        <span className="flex min-h-(--control-h) items-center justify-end tabular-nums max-md:justify-start max-md:font-semibold">{row.posting === "excluded_pre_cutover" ? "นับในยอดยกมาแล้ว" : amount === null ? "-" : signedMoney(amount)}</span>
        <Button type="button" variant="ghost" size="icon" className="max-md:justify-self-end" aria-label={`ลบบรรทัดที่ ${index + 1}`} title="ลบบรรทัด" onClick={() => form.remove(row.key)}><Trash2 aria-hidden="true" /></Button>
      </li>;
    })}</ul>}
    <div className="flex flex-wrap gap-2">
      {([["material", "เพิ่มสินค้า"], ["expense", "เพิ่มค่าใช้จ่าย เช่น ค่าส่ง"], ["discount", "เพิ่มส่วนลด"]] as const).map(([kind, label]) =>
        <Button key={kind} type="button" variant="outline" size="sm" className="h-auto min-h-(--tap-min) border-dashed text-primary" onClick={() => add(kind)}><Plus aria-hidden="true" />{label}</Button>)}
    </div>
  </div>;
}

export function BillSumFields({ form }: { form: BillForm }) {
  const id = useId();
  const { header, set, setup, vatMode, computedVat, sums } = form;
  const rate = `${setup.rateBp / 100}%`;
  const rows = sums ? [["ก่อน VAT", sums.preVat], ["VAT", sums.vat], ["ยอดตามบิล", sums.total]] : null;
  return <div className="grid gap-3">
    <div className="grid items-start gap-x-6 gap-y-3 md:grid-cols-2">
      <Field><FieldLabel htmlFor={`${id}-vat`}>VAT ตามบิล</FieldLabel>
        <div className="flex gap-2">
          <Input id={`${id}-vat`} className="min-w-0 flex-1 text-end tabular-nums" inputMode="decimal" autoComplete="off" disabled={!vatMode} value={vatMode ? header.invoiceVat : ""} onChange={event => set({ invoiceVat: event.target.value })} />
          <button type="button" className={secondaryActionClass} disabled={!computedVat || computedVat.startsWith("-")} onClick={() => { if (computedVat) set({ invoiceVat: satangToBaht(computedVat) }); }}>คิด {rate}</button>
        </div>
        <p className={`${formHintClass} m-0`}>{vatMode ? "พิมพ์ตามบิล หรือกดปุ่มให้คิดจากรายการ" : header.vatMode ? "บิลนี้ไม่มี VAT" : "เลือก “VAT ในบิล” ก่อน"}</p></Field>
      {rows ? <dl className="m-0 grid gap-2 text-sm">{rows.map(([name, cents], index) =>
        <div key={name} className={`flex justify-between gap-3 ${index === 2 ? "font-semibold" : ""}`}><dt>{name}</dt><dd className="m-0 tabular-nums">{signedMoney(cents)}</dd></div>)}</dl>
        : <p className={`${formHintClass} m-0 self-center`}>ยอดรวมจะขึ้นเมื่อใส่ราคาครบทุกบรรทัดและใส่ VAT แล้ว</p>}
    </div>
    {sums?.isVatOff && computedVat && <p className={`${noticeClass} m-0`}>VAT ไม่ตรงกับรายการ คิดได้ {signedMoney(computedVat)} แต่ใส่ไว้ {signedMoney(sums.vat)} ตรวจจำนวน ราคา หรือ VAT อีกครั้ง ถ้าต่างเกิน 1 บาทจะยืนยันบิลไม่ได้</p>}
  </div>;
}
