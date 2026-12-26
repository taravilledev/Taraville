"use client";

import { useRef, useState } from "react";
import { ActionForm, type ActionState } from "@/app/(backoffice)/walkin/action-form";
import { checkRowClass } from "@/components/check-row";
import { formHintClass } from "@/components/form-card";
import { noticeClass } from "@/components/notice";
import { secondaryActionClass } from "@/components/action-link-styles";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { formatMoney, parseMoney } from "@/lib/sales/money";
import { unitCostBaht } from "@/lib/stock/opening-input";
import { Plus } from "lucide-react";
import { RemoveButton } from "@/components/ui/icon-button";

type Action = (state: ActionState, data: FormData) => Promise<ActionState>;
export type EditorProduct = { id: string; name: string; unit: string; decimals: number };
export type EditorLine = { productId: string; quantity: string; preVat: string; vat: string };
type Row = EditorLine & { key: number };

const toCents = (baht: string) => { try { return parseMoney(baht); } catch { return null; } };

export function OpeningEditor({ products, initial, save, confirm, canConfirm, replaces }: {
  products: EditorProduct[]; initial: EditorLine[]; save: Action; confirm: Action | null; canConfirm: boolean; replaces: string | null;
}) {
  const next = useRef(initial.length);
  const [rows, setRows] = useState<Row[]>(() => initial.map((line, key) => ({ ...line, key })));
  const [picked, setPicked] = useState("");
  const wire = (list: Row[]) => JSON.stringify(list.map(({ productId, quantity, preVat, vat }) => ({ productId, quantity, preVat, vat })));
  const dirty = wire(rows) !== wire(initial.map((line, key) => ({ ...line, key })));
  const byId = new Map(products.map(product => [product.id, product]));
  const unused = products.filter(product => !rows.some(row => row.productId === product.id));
  const missing = rows.filter(row => row.preVat.trim() === "").length;
  const total = rows.reduce((sum, row) => sum + BigInt(toCents(row.preVat) ?? "0"), BigInt(0));
  const change = (key: number, patch: Partial<EditorLine>) => setRows(list => list.map(row => row.key === key ? { ...row, ...patch } : row));
  const add = () => {
    if (!picked) return;
    setRows(list => [...list, { key: next.current++, productId: picked, quantity: "", preVat: "", vat: "" }]);
    setPicked("");
  };
  return <>
    <h2>รายการที่นับได้</h2>
    {rows.length === 0 && <p className="mb-4 text-muted-foreground">ยังไม่มีรายการ · คลังว่างก็ยืนยันได้โดยไม่ต้องมีรายการ</p>}
    <ActionForm action={save} label="บันทึกร่าง">
      <input type="hidden" name="lines" value={wire(rows)} />
      {rows.length > 0 && <div className="mb-4 overflow-x-auto"><table className="w-full text-sm">
        <thead><tr className="text-left"><th>สินค้า</th><th>จำนวน</th><th>มูลค่าก่อน VAT *</th><th>VAT</th><th>ต้นทุนต่อหน่วย</th><th><span className="sr-only">ลบ</span></th></tr></thead>
        <tbody>{rows.map(row => {
          const product = byId.get(row.productId);
          const cents = toCents(row.preVat);
          const qty = Number(row.quantity);
          return <tr key={row.key} className="border-t align-top">
            <td className="py-2 pr-2">{product?.name ?? "สินค้าที่ปิดใช้งาน"}</td>
            <td className="py-2 pr-2"><Input aria-label={`จำนวน ${product?.name ?? ""}`} inputMode="decimal" required value={row.quantity}
              onChange={event => change(row.key, { quantity: event.target.value })} /> <span className="text-muted-foreground">{product?.unit}</span></td>
            <td className="py-2 pr-2"><Input aria-label={`มูลค่าก่อน VAT ${product?.name ?? ""}`} inputMode="decimal" value={row.preVat}
              onChange={event => change(row.key, { preVat: event.target.value })} />
              {row.preVat.trim() === "" && <p className="m-0 text-warn-ink">ใส่มูลค่าก่อนยืนยัน</p>}</td>
            <td className="py-2 pr-2"><Input aria-label={`VAT ${product?.name ?? ""}`} inputMode="decimal" value={row.vat}
              onChange={event => change(row.key, { vat: event.target.value })} /></td>
            <td className="py-2 pr-2">{cents !== null && qty > 0 ? unitCostBaht(cents, row.quantity) : "-"}</td>
            <td className="py-2"><RemoveButton label={`ลบ${product ? ` ${product.name}` : "แถวนี้"}`} onClick={() => setRows(list => list.filter(item => item.key !== row.key))} /></td>
          </tr>;
        })}</tbody>
      </table></div>}
      <div className="mb-4 flex flex-wrap items-end gap-2">
        <Field><FieldLabel htmlFor="opening-add">เพิ่มสินค้า</FieldLabel>
          <NativeSelect id="opening-add" value={picked} onChange={event => setPicked(event.target.value)}>
            <option value="">เลือกสินค้า</option>
            {unused.map(product => <option key={product.id} value={product.id}>{product.name}</option>)}
          </NativeSelect></Field>
        <button type="button" className={secondaryActionClass} onClick={add} disabled={!picked}><Plus aria-hidden="true" />เพิ่มรายการ</button>
      </div>
      <p className={formHintClass}>{rows.length} รายการ · ก่อน VAT {formatMoney(total.toString())}
        {missing > 0 && ` · ยังยืนยันไม่ได้ · ${missing} รายการไม่มีมูลค่า`}</p>
    </ActionForm>
    {confirm && (dirty
      ? <p className={`${noticeClass} mt-4`}>มีการแก้ไขที่ยังไม่ได้บันทึก · กด &quot;บันทึกร่าง&quot; ก่อนยืนยันยอดยกมา</p>
      : canConfirm && missing === 0 && <details className="mt-4">
        <summary>ยืนยันยอดยกมา</summary>
        <ActionForm action={confirm} label="ยืนยันยอดยกมา">
          {replaces && <>
            <p className={formHintClass}>ยืนยันชุดนี้แล้ว ระบบจะยกเลิกชุดเดิม ({replaces}) ให้</p>
            <Field><FieldLabel htmlFor="opening-reason">เหตุผล *</FieldLabel><Input id="opening-reason" name="reason" required maxLength={500} /></Field>
          </>}
          <label className={checkRowClass}><input type="checkbox" name="confirm_operation" required />ยืนยันว่ายอดยกมานี้ถูกต้อง</label>
        </ActionForm>
      </details>)}
  </>;
}
