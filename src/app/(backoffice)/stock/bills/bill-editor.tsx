"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { ActionForm, type ActionState } from "@/app/(backoffice)/walkin/action-form";
import { checkRowClass } from "@/components/check-row";
import { formHintClass } from "@/components/form-card";
import { noticeClass } from "@/components/notice";
import { secondaryActionClass } from "@/components/action-link-styles";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { parseMoney } from "@/lib/sales/money";
import { formatUnitPrice, lineSatang, parseUnitPrice } from "@/lib/stock/unit-price";
import { signedMoney, vatModeLabel } from "@/lib/stock/bill-labels";
import { formatThaiDate } from "@/lib/stock/opening-input";
import { lookupSupplier } from "./actions";

type Action = (state: ActionState, data: FormData) => Promise<ActionState>;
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
export type EditorBill = {
  id: string | null; header: { supplierId: string; billNo: string; billDate: string; vatMode: string; invoiceVat: string };
  lines: EditorLine[];
  totals: { pre: string; computedVat: string; invoiceVat: string; difference: string; total: string } | null;
};
type Row = EditorLine & { key: number };
type Lookup = Awaited<ReturnType<typeof lookupSupplier>>;

const toCents = (baht: string) => { try { return parseMoney(baht); } catch { return null; } };
const emptyRow = (kind: EditorLine["kind"], projectId: string): EditorLine => ({ kind, productId: "", categoryId: "", quantity: "1", price: "", discount: "", projectId, plotId: "" });

export function BillEditor({ setup, bill, save, remove, confirm }: {
  setup: EditorSetup; bill: EditorBill; save: Action; remove: Action | null; confirm: Action | null;
}) {
  const next = useRef(bill.lines.length);
  const [header, setHeader] = useState(bill.header);
  const [rows, setRows] = useState<Row[]>(() => bill.lines.map((line, key) => ({ ...line, key })));
  const [allDest, setAllDest] = useState("");
  const [lookup, setLookup] = useState<Lookup>({ vatDefault: null, duplicates: [] });
  const [looked, setLooked] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [, startLookup] = useTransition();
  const wire = (list: EditorLine[]) => JSON.stringify(list.map(({ kind, productId, categoryId, quantity, price, discount, projectId, plotId }) =>
    ({ kind, productId, categoryId, quantity, price, discount, projectId, plotId })));
  const dirty = wire(rows) !== wire(bill.lines) || JSON.stringify(header) !== JSON.stringify(bill.header);
  const projectById = new Map(setup.projects.map(project => [project.id, project]));
  const set = (patch: Partial<typeof header>) => setHeader(current => ({ ...current, ...patch }));
  const change = (key: number, patch: Partial<EditorLine>) => setRows(list => list.map(row => row.key === key ? { ...row, ...patch } : row));

  // Supplier and bill number lookups: the VAT default (ADR 0069) and a duplicate warning. Read-only server action.
  useEffect(() => {
    if (!header.supplierId) return;
    const timer = setTimeout(() => startLookup(async () => {
      const found = await lookupSupplier({ supplierId: header.supplierId, billNo: header.billNo });
      setLookup(found); setLooked(true);
      if (!bill.id && !header.vatMode && found.vatDefault) set({ vatMode: found.vatDefault.vat_mode });
    }), 400);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a supplier or number change should look again
  }, [header.supplierId, header.billNo]);

  const addRow = (kind: EditorLine["kind"]) => setRows(list => [...list, { ...emptyRow(kind, setup.canIssue ? allDest : ""), key: next.current++ }]);
  const lineAmount = (row: Row) => {
    if (row.kind === "discount") { const cents = toCents(row.discount); return cents ? `-${cents}` : null; }
    const price = parseUnitPrice(row.price);
    return price === null ? null : lineSatang(row.quantity, price);
  };
  const vatNote = !header.vatMode || !lookup.vatDefault ? null : header.vatMode !== lookup.vatDefault.vat_mode
    ? `ไม่ตรงกับบิลก่อนๆ ของผู้ขายนี้ (ปกติ “${vatModeLabel[lookup.vatDefault.vat_mode]}” · ${lookup.vatDefault.number} · ${formatThaiDate(lookup.vatDefault.bill_date)}) · ตรวจหัวบิลอีกครั้ง ถ้าถูกแล้วบันทึกต่อได้`
    : `เลือกให้ตามบิลล่าสุดของผู้ขายนี้ · ${lookup.vatDefault.number} · ${formatThaiDate(lookup.vatDefault.bill_date)} · เปลี่ยนได้ถ้าหัวบิลใบนี้ต่างไป`;
  const noHistory = looked && header.supplierId && !lookup.vatDefault;
  const totals = !dirty ? bill.totals : null;
  const mismatch = totals && Math.abs(Number(totals.difference)) > 100;
  const unsavedLabel = `มีการแก้ไขที่ยังไม่ได้บันทึก · กด "บันทึกร่าง" ก่อนตรวจและยืนยัน`;

  return <>
    <ActionForm action={save} label="บันทึกร่าง">
      <input type="hidden" name="header" value={JSON.stringify(header)} />
      <input type="hidden" name="lines" value={wire(rows)} />
      <h2>หัวบิล</h2>
      <div className="grid gap-3 min-[641px]:grid-cols-3">
        <Field><FieldLabel htmlFor="bill-supplier">ผู้ขาย *</FieldLabel>
          <NativeSelect id="bill-supplier" value={header.supplierId} onChange={event => { setLooked(false); set({ supplierId: event.target.value }); }}>
            <option value="">เลือกผู้ขาย</option>
            {setup.suppliers.map(supplier => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}
          </NativeSelect></Field>
        <Field><FieldLabel htmlFor="bill-no">เลขที่บิลของผู้ขาย *</FieldLabel>
          <Input id="bill-no" maxLength={100} value={header.billNo} onChange={event => set({ billNo: event.target.value })} /></Field>
        <Field><FieldLabel htmlFor="bill-date">วันที่บิล *</FieldLabel>
          <Input id="bill-date" type="date" value={header.billDate} onChange={event => set({ billDate: event.target.value })} />
          <p className={formHintClass}>ห้ามเป็นวันในอนาคต</p></Field>
      </div>
      {lookup.duplicates.length > 0 && <p className={`${noticeClass} mt-3`}>เลขบิลนี้เคยบันทึกแล้ว · {lookup.duplicates.map(item =>
        `${item.number} จากผู้ขายเดียวกัน วันที่ ${formatThaiDate(item.bill_date)}${item.total_cents ? ` ยอด ${signedMoney(item.total_cents)} บาท` : ""}`).join(" · ")}</p>}
      <Field className="mt-3"><FieldLabel htmlFor="bill-vat">VAT ในบิล *</FieldLabel>
        <NativeSelect id="bill-vat" value={header.vatMode} onChange={event => set({ vatMode: event.target.value })}>
          <option value="">เลือก VAT</option>
          {(Object.keys(vatModeLabel) as Mode[]).map(mode => <option key={mode} value={mode}>{vatModeLabel[mode]}</option>)}
        </NativeSelect>
        {vatNote && <p className={formHintClass}>{vatNote}</p>}
        {noHistory && <p className={formHintClass}>ผู้ขายนี้ยังไม่มีบิลในระบบ · เลือก VAT ตามหัวบิล แล้วครั้งต่อไประบบจะเลือกให้</p>}
      </Field>

      <h2 className="mt-6">รายการในบิล</h2>
      <p className={formHintClass}>ราคาต่อหน่วยกรอกตามที่พิมพ์ในบิล</p>
      <div className="mb-3 flex flex-wrap items-end gap-2">
        <Field><FieldLabel htmlFor="bill-all-dest">ปลายทางทุกบรรทัด</FieldLabel>
          <NativeSelect id="bill-all-dest" value={allDest} disabled={!setup.canIssue} onChange={event => setAllDest(event.target.value)}>
            <option value="">เข้าคลัง</option>
            {setup.canIssue && setup.projects.map(project => <option key={project.id} value={project.id}>{project.label}{project.cancelled ? " (ยกเลิกแล้ว)" : ""}</option>)}
          </NativeSelect></Field>
        <button type="button" className={secondaryActionClass} onClick={() => setRows(list => list.map(row => ({ ...row, projectId: allDest, plotId: "" })))}>ใช้กับทุกบรรทัด</button>
      </div>
      {!setup.canIssue && <p className={formHintClass}>ส่งตรงหน้างานต้องมีสิทธิ์ “เบิกสินค้า” · ถ้าไม่มีจะเลือกได้แค่เข้าคลัง</p>}
      {rows.length > 0 && <div className="mb-3 overflow-x-auto"><table className="w-full min-w-[56rem] text-sm">
        <thead><tr className="text-left"><th>ประเภท</th><th>รายการ</th><th>จำนวน</th><th>ราคา/หน่วย</th><th>ปลายทาง</th><th>แปลง</th><th>จำนวนเงิน</th><th><span className="sr-only">ลบ</span></th></tr></thead>
        <tbody>{rows.map(row => {
          const project = projectById.get(row.projectId);
          const product = setup.products.find(item => item.id === row.productId);
          const amount = lineAmount(row);
          return <tr key={row.key} className="border-t align-top">
            <td className="py-2 pr-2">{row.kind === "material" ? "วัสดุ" : row.kind === "expense" ? "ค่าใช้จ่าย" : "ส่วนลด"}</td>
            <td className="py-2 pr-2">{row.kind === "material" ? <NativeSelect aria-label="สินค้า" value={row.productId} onChange={event => change(row.key, { productId: event.target.value })}>
              <option value="">เลือกสินค้า</option>{setup.products.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</NativeSelect>
              : row.kind === "expense" ? <NativeSelect aria-label="หมวดค่าใช้จ่าย" value={row.categoryId} onChange={event => change(row.key, { categoryId: event.target.value })}>
              <option value="">เลือกหมวด</option>{setup.categories.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}</NativeSelect> : "ส่วนลด"}</td>
            <td className="py-2 pr-2">{row.kind !== "discount" && <><Input aria-label="จำนวน" inputMode="decimal" value={row.quantity} onFocus={event => event.target.select()} onChange={event => change(row.key, { quantity: event.target.value })} />
              {product && <span className="text-muted-foreground">{product.unit}</span>}</>}</td>
            <td className="py-2 pr-2">{row.kind === "discount"
              ? <Input aria-label="ยอดส่วนลด (บาท)" inputMode="decimal" placeholder="ยอดส่วนลด" value={row.discount} onChange={event => change(row.key, { discount: event.target.value })} />
              : <Input aria-label="ราคาต่อหน่วย" inputMode="decimal" value={row.price} onChange={event => change(row.key, { price: event.target.value })} />}</td>
            <td className="py-2 pr-2"><NativeSelect aria-label="ปลายทาง" value={row.projectId} onChange={event => change(row.key, { projectId: event.target.value, plotId: "" })}>
              <option value="">เข้าคลัง</option>
              {setup.canIssue && setup.projects.map(item => <option key={item.id} value={item.id}>{item.label}{item.cancelled ? " (ยกเลิกแล้ว)" : ""}</option>)}
              {!setup.canIssue && project && <option value={project.id}>{project.label}</option>}
            </NativeSelect></td>
            <td className="py-2 pr-2">{project && project.plots.length > 0 && <NativeSelect aria-label="แปลง" value={row.plotId} onChange={event => change(row.key, { plotId: event.target.value })}>
              <option value="">ไม่ระบุแปลง</option>{project.plots.map(plot => <option key={plot.id} value={plot.id}>{plot.name}</option>)}</NativeSelect>}</td>
            <td className="py-2 pr-2">{row.posting === "excluded_pre_cutover" ? "นับในยอดยกมาแล้ว" : amount === null ? "-" : signedMoney(amount)}</td>
            <td className="py-2"><button type="button" className={secondaryActionClass} onClick={() => setRows(list => list.filter(item => item.key !== row.key))}>ลบ</button></td>
          </tr>;
        })}</tbody>
      </table></div>}
      <div className="mb-4 flex flex-wrap gap-2">
        <button type="button" className={secondaryActionClass} onClick={() => addRow("material")}>+ วัสดุ</button>
        <button type="button" className={secondaryActionClass} onClick={() => addRow("expense")}>+ ค่าใช้จ่าย</button>
        <button type="button" className={secondaryActionClass} onClick={() => addRow("discount")}>+ ส่วนลด</button>
      </div>

      <Field className="max-w-xs"><FieldLabel htmlFor="bill-invoice-vat">VAT ตามบิล *</FieldLabel>
        <Input id="bill-invoice-vat" inputMode="decimal" value={header.invoiceVat} onChange={event => set({ invoiceVat: event.target.value })} /></Field>
      {totals ? <dl className="mt-3 text-sm">
        <div>ยอดก่อน VAT {signedMoney(totals.pre)}</div>
        <div>VAT {setup.rateBp / 100}% (คำนวณ) {signedMoney(totals.computedVat)}</div>
        <div>VAT ตามบิล {signedMoney(totals.invoiceVat)}</div>
        <div className="font-medium">รวมทั้งบิล {signedMoney(totals.total)}</div>
      </dl> : <p className={formHintClass}>ยอดรวมจะคำนวณใหม่หลังกดบันทึกร่าง</p>}
      {mismatch && totals && <p className={`${noticeClass} mt-3`}>VAT ไม่ตรงกับบิล · คำนวณได้ {signedMoney(totals.computedVat)} แต่บิลพิมพ์ {signedMoney(totals.invoiceVat)} (ต่าง {signedMoney(totals.difference)}) · ตรวจจำนวนหรือราคาอีกครั้ง</p>}
    </ActionForm>

    {bill.id && remove && <details className="mt-4"><summary>ลบร่าง</summary>
      <p className={formHintClass}>ลบร่างนี้ถาวร ยกเลิกไม่ได้</p>
      <ActionForm action={remove} label="ลบร่าง" destructive><span /></ActionForm></details>}

    {bill.id && confirm && (dirty ? <p className={`${noticeClass} mt-4`}>{unsavedLabel}</p>
      : !reviewing ? <button type="button" className={`${secondaryActionClass} mt-4`} onClick={() => setReviewing(true)}>ตรวจก่อนยืนยัน</button>
      : <Review setup={setup} rows={rows} header={header} duplicates={lookup.duplicates.length > 0} confirm={confirm} back={() => setReviewing(false)} />)}
  </>;
}

function Review({ setup, rows, header, duplicates, confirm, back }: {
  setup: EditorSetup; rows: Row[]; header: EditorBill["header"]; duplicates: boolean; confirm: Action; back: () => void;
}) {
  const projectById = new Map(setup.projects.map(project => [project.id, project]));
  const name = (row: Row) => row.label ?? (row.kind === "material" ? setup.products.find(item => item.id === row.productId)?.name : row.kind === "expense" ? setup.categories.find(item => item.id === row.categoryId)?.label : "ส่วนลด") ?? "";
  const before = Boolean(setup.cutoverDate && header.billDate && header.billDate < setup.cutoverDate);
  const excluded = rows.filter(row => before && row.kind !== "expense" && !row.projectId);
  const lots = rows.filter(row => row.kind === "material" && !row.projectId && !excluded.includes(row));
  const projectIds = [...new Set(rows.filter(row => row.projectId && !excluded.includes(row)).map(row => row.projectId))];
  const cancelled = projectIds.map(id => projectById.get(id)).filter(project => project?.cancelled);
  return <ActionForm action={confirm} label="ยืนยันบิล" secondaryAction={{ label: "← กลับไปแก้", onClick: back }}>
    <h2 className="mt-4">ตรวจก่อนยืนยัน</h2>
    <ul>
      {lots.length > 0 && <li>เข้าคลัง {lots.length} ล็อต · {lots.map(name).join(", ")}</li>}
      {projectIds.map(id => <li key={id}>ออกใบเบิกอัตโนมัติให้ {projectById.get(id)?.label} · ลงต้นทุนโครงการนี้</li>)}
      {rows.some(row => !row.projectId && row.kind === "expense") && <li>ค่าใช้จ่ายของคลังลงเป็นค่าใช้จ่ายคลัง</li>}
    </ul>
    {duplicates && <label className={checkRowClass}><input type="checkbox" name="acknowledge_duplicate" required />ตรวจแล้ว ไม่ใช่บิลเดียวกัน</label>}
    {before && <div className={`${noticeClass} mt-3`}>
      <p>วันที่บิลก่อนวันสลับระบบ ({formatThaiDate(setup.cutoverDate!)}) · บรรทัดที่เข้าคลังจะไม่ถูกนับ เพราะของนั้นนับรวมในยอดยกมาแล้ว</p>
      {setup.isExecutive && excluded.map(row => <div key={row.key}>
        <label className={checkRowClass}><input type="checkbox" name={`override:${row.lineId}`} />นับบรรทัด “{name(row)}” เข้าคลัง (ของมาหลังวันนับ)</label>
        <Field><FieldLabel htmlFor={`reason-${row.lineId}`}>เหตุผล *</FieldLabel><Input id={`reason-${row.lineId}`} name={`reason:${row.lineId}`} maxLength={500} /></Field>
      </div>)}
    </div>}
    {cancelled.length > 0 && setup.isExecutive && <Field className="mt-3"><FieldLabel htmlFor="bill-late-reason">เหตุผลที่ลงบิลย้อนหลังให้โครงการที่ยกเลิกแล้ว *</FieldLabel>
      <Input id="bill-late-reason" name="late_reason" maxLength={500} required /></Field>}
    <p className={formHintClass}>ยืนยันแล้วแก้ไม่ได้ · ถ้าผิดต้องให้ผู้บริหารกลับรายการแล้วคีย์ใหม่</p>
    <label className={checkRowClass}><input type="checkbox" name="confirm_operation" required />ยืนยันว่าบิลนี้ถูกต้อง</label>
  </ActionForm>;
}

export { formatUnitPrice };
