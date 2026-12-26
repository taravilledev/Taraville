"use client";

import { useRef, useState } from "react";
import { ActionForm, type ActionState } from "@/app/(backoffice)/walkin/action-form";
import { primaryActionClass, secondaryActionClass } from "@/components/action-link-styles";
import { formHintClass } from "@/components/form-card";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { formatMoney } from "@/lib/sales/money";
import { formatThaiDate, parseQuantity } from "@/lib/stock/opening-input";
import { estimateCents, fromMilli, previewIssue, toMilli, type PreviewLot } from "@/lib/stock/issue-preview";
import { Plus } from "lucide-react";
import { RemoveButton } from "@/components/ui/icon-button";

type Action = (state: ActionState, data: FormData) => Promise<ActionState>;
export type IssueProject = { id: string; label: string; plots: { id: string; name: string }[] };
export type IssueProduct = { id: string; name: string; unit: string; decimals: number };
export type IssueLot = PreviewLot & { productId: string };
type Row = { key: number; productId: string; quantity: string; lotId: string };

export function IssueEditor({ projects, products, lots, showCost, initialProductId, action }: {
  projects: IssueProject[]; products: IssueProduct[]; lots: IssueLot[]; showCost: boolean; initialProductId: string; action: Action;
}) {
  const next = useRef(1);
  const [projectId, setProjectId] = useState("");
  const [plotId, setPlotId] = useState("");
  const [note, setNote] = useState("");
  const [rows, setRows] = useState<Row[]>(() => initialProductId && products.some(item => item.id === initialProductId)
    ? [{ key: 0, productId: initialProductId, quantity: "1", lotId: "" }] : []);
  const [search, setSearch] = useState("");
  const [pick, setPick] = useState("");
  const productById = new Map(products.map(item => [item.id, item]));
  const lotsOf = (productId: string) => lots.filter(lot => lot.productId === productId);
  const onHand = (productId: string) => lotsOf(productId).reduce((sum, lot) => sum + toMilli(lot.open), 0);
  const plots = projects.find(item => item.id === projectId)?.plots ?? [];
  const taken = new Set(rows.map(row => row.productId));
  const needle = search.trim().toLowerCase();
  const choices = products.filter(item => !taken.has(item.id) && (!needle || item.name.toLowerCase().includes(needle)));
  const change = (key: number, patch: Partial<Row>) => setRows(list => list.map(row => row.key === key ? { ...row, ...patch } : row));
  const add = () => {
    const productId = pick || choices[0]?.id;
    if (!productId) return;
    setRows(list => [...list, { key: next.current++, productId, quantity: "1", lotId: "" }]);
    setSearch(""); setPick("");
  };

  const checked = rows.map(row => {
    const product = productById.get(row.productId)!;
    const quantity = parseQuantity(row.quantity, product.decimals);
    const preview = quantity ? previewIssue(lotsOf(row.productId), quantity, row.lotId) : null;
    return { row, product, quantity, preview, short: Boolean(preview?.short) };
  });
  const shortCount = checked.filter(item => item.short).length;
  const invalidCount = checked.filter(item => !item.quantity).length;
  const ready = Boolean(projectId) && rows.length > 0 && shortCount === 0 && invalidCount === 0;
  const payload = JSON.stringify({ projectId, plotId, note, lines: rows.map(({ productId, quantity, lotId }) => ({ productId, quantity, lotId })) });
  const costColumn = showCost;

  return <>
    <h2>เบิกไปที่</h2>
    <div className="grid gap-3 min-[641px]:grid-cols-3">
      <Field><FieldLabel htmlFor="issue-project">โครงการ *</FieldLabel>
        <NativeSelect id="issue-project" value={projectId} onChange={event => { setProjectId(event.target.value); setPlotId(""); }}>
          <option value="">เลือกโครงการ</option>
          {projects.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
        </NativeSelect>
        <p className={formHintClass}>แสดงเฉพาะโครงการที่ใช้งานอยู่</p></Field>
      <Field><FieldLabel htmlFor="issue-plot">แปลง</FieldLabel>
        <NativeSelect id="issue-plot" value={plotId} disabled={plots.length === 0} onChange={event => setPlotId(event.target.value)}>
          <option value="">ไม่ระบุแปลง</option>
          {plots.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </NativeSelect></Field>
      <Field><FieldLabel htmlFor="issue-note">หมายเหตุ</FieldLabel>
        <Input id="issue-note" maxLength={500} value={note} onChange={event => setNote(event.target.value)} /></Field>
    </div>

    <h2 className="mt-6">ของที่เบิก</h2>
    {rows.length > 0 && <div className="relative mb-3 overflow-x-auto"><table className="w-full min-w-[44rem] text-sm">
      <thead><tr className="text-left"><th>สินค้า</th><th>คงเหลือ</th><th>จำนวนที่เบิก</th><th>ตัดจากล็อต</th>{costColumn && <th>ต้นทุน (ก่อน VAT)</th>}<th><span className="sr-only">ลบ</span></th></tr></thead>
      <tbody>{checked.map(({ row, product, quantity, preview, short }) => {
        const available = preview?.available ?? (row.lotId ? 0 : onHand(row.productId));
        const rowLots = lotsOf(row.productId);
        const cents = preview && !short ? estimateCents(preview.pieces) : null;
        return <tr key={row.key} className="border-t align-top">
          <td className="py-2 pr-2">{product.name}</td>
          <td className="py-2 pr-2">{fromMilli(onHand(row.productId), product.decimals)} {product.unit}</td>
          <td className="py-2 pr-2"><Input aria-label={`จำนวนที่เบิก ${product.name}`} inputMode="decimal" aria-invalid={!quantity || short} value={row.quantity} onChange={event => change(row.key, { quantity: event.target.value })} />
            {!quantity && <p className="m-0 text-destructive">ใส่จำนวนมากกว่า 0 (ทศนิยมไม่เกิน {product.decimals} ตำแหน่ง)</p>}
            {short && <p className="m-0 text-destructive">ของไม่พอ · เหลือ {fromMilli(available, product.decimals)} {product.unit}{row.lotId ? " ในล็อตที่เลือก" : ""}</p>}</td>
          <td className="py-2 pr-2">{row.lotId ? "ล็อตที่เลือกเอง · " : ""}
            {preview && preview.pieces.length > 0 ? preview.pieces.map(piece => `${piece.lot.doc ?? "-"} ${fromMilli(piece.take, product.decimals)}`).join(" + ") : "-"}
            <div className="mt-1"><Dialog>
              <DialogTrigger className={secondaryActionClass} disabled={rowLots.length === 0}>เลือกเอง</DialogTrigger>
              <DialogContent title={`เลือกล็อตเอง · ${product.name}`} description="ปกติระบบตัดจากล็อตเก่าสุดก่อน · เลือกเองเมื่อของจริงหยิบจากล็อตอื่น">
                <ul className="m-0 flex list-none flex-col gap-2 p-0">{rowLots.map(lot => <li key={lot.id} className="flex flex-wrap items-center justify-between gap-2 border-b pb-2">
                  <span>{lot.doc ?? "-"}<br /><span className="text-muted-foreground">{formatThaiDate(lot.fifoAt)} · เหลือ {fromMilli(toMilli(lot.open), product.decimals)} {product.unit}
                    {lot.unitCostCents !== undefined && ` · ${formatMoney(lot.unitCostCents)} / หน่วย`}</span></span>
                  <button type="button" className={primaryActionClass} onClick={event => { change(row.key, { lotId: lot.id }); event.currentTarget.closest("dialog")?.close(); }}>ใช้ล็อตนี้</button>
                </li>)}</ul>
                <button type="button" className={secondaryActionClass} onClick={event => { change(row.key, { lotId: "" }); event.currentTarget.closest("dialog")?.close(); }}>ใช้ลำดับอัตโนมัติ</button>
              </DialogContent>
            </Dialog></div></td>
          {costColumn && <td className="py-2 pr-2">{cents === null ? "-" : `~ ${formatMoney(String(cents))}`}</td>}
          <td className="py-2"><RemoveButton label={`ลบ ${product.name}`} onClick={() => setRows(list => list.filter(item => item.key !== row.key))} /></td>
        </tr>;
      })}</tbody>
    </table></div>}
    <div className="mb-4 flex flex-wrap items-end gap-2">
      <Field><FieldLabel htmlFor="issue-search">ค้นหาสินค้าที่จะเพิ่ม</FieldLabel>
        <Input id="issue-search" value={search} onChange={event => { setSearch(event.target.value); setPick(""); }} /></Field>
      <Field><FieldLabel htmlFor="issue-pick">สินค้า</FieldLabel>
        <NativeSelect id="issue-pick" value={pick || choices[0]?.id || ""} onChange={event => setPick(event.target.value)}>
          {choices.length === 0 && <option value="">ไม่พบสินค้า</option>}
          {choices.map(item => <option key={item.id} value={item.id}>{item.name} · คงเหลือ {fromMilli(onHand(item.id), item.decimals)} {item.unit}</option>)}
        </NativeSelect></Field>
      <button type="button" className={secondaryActionClass} disabled={choices.length === 0} onClick={add}><Plus aria-hidden="true" />เพิ่มสินค้า</button>
    </div>
    {costColumn && rows.length > 0 && <p className={formHintClass}>ต้นทุนในตารางเป็นค่าประมาณ · ต้นทุนจริงคิดตามส่วนของล็อตตอนยืนยัน</p>}
    {shortCount > 0 && <p className="text-destructive" role="alert">ของในคลังไม่พอ {shortCount} รายการ · ลดจำนวน หรือบันทึกบิลซื้อเข้าคลังก่อน ระบบไม่ให้ยอดติดลบ</p>}

    {ready ? <ActionForm action={action} label="ยืนยันเบิก" pendingLabel="กำลังเบิก…" secondaryAction={{ label: "ยกเลิก", href: "/stock/on-hand" }}>
      <input type="hidden" name="payload" value={payload} />
    </ActionForm> : <div className="mt-4 flex items-center justify-between gap-6 pt-2 pb-3 max-[640px]:flex-col max-[640px]:items-stretch">
      <a className={secondaryActionClass} href="/stock/on-hand">ยกเลิก</a>
      <button type="button" className={primaryActionClass} disabled>ยืนยันเบิก</button>
    </div>}
    {!ready && shortCount === 0 && <p className={formHintClass}>{!projectId ? "เลือกโครงการ" : rows.length === 0 ? "เพิ่มสินค้าที่จะเบิกอย่างน้อย 1 รายการ" : "ตรวจจำนวนที่เบิกให้ถูกต้องก่อน"}แล้วจึงยืนยันเบิกได้</p>}
  </>;
}
