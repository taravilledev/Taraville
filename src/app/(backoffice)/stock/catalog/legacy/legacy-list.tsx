"use client";

import { useActionState, useState, type MouseEvent } from "react";
import Link from "next/link";
import type { LegacyRow } from "@/lib/stock/legacy";
import type { LegacyKind, LegacyParams } from "@/lib/stock/legacy-params";
import { formatThaiDate } from "@/lib/stock/opening-input";
import { formatUnitPrice } from "@/lib/stock/unit-price";
import { formatMoney } from "@/lib/sales/money";
import { Status } from "@/components/status";
import { primaryActionClass, secondaryActionClass } from "@/components/action-link-styles";
import { useConfirm } from "@/components/confirm-dialog";
import { decideLegacy } from "./actions";

const noun = { product: "สินค้า", supplier: "ผู้ขาย" } as const;
const memberState = { imported: "เอามาแล้ว", skipped: "ไม่เอา" } as const;
const small = "min-h-(--tap-min) px-4";

// Row and bulk buttons share one form and one action. The picker never shows the developer's old move / don't-move guess (ADR 0074).
export function LegacyList({ kind, rows, params }: { kind: LegacyKind; rows: LegacyRow[]; params: Omit<LegacyParams, "kind" | "page"> & { page: number } }) {
  const [selected, setSelected] = useState<string[]>([]);
  const [state, submit, pending] = useActionState(decideLegacy, { error: "" });
  const { confirm, confirmDialog } = useConfirm();
  const toggle = (id: string) => setSelected(current => current.includes(id) ? current.filter(item => item !== id) : [...current, id]);
  // "เอามา" has no undo on this page, so every import is reviewed first; the clicked button is re-submitted to keep its act value.
  const reviewImport = async (event: MouseEvent<HTMLButtonElement>, ids: string[]) => {
    event.preventDefault();
    const button = event.currentTarget;
    const picked = rows.filter(row => ids.includes(row.id));
    if (await confirm(importReview(kind, picked, ids.length))) button.form?.requestSubmit(button);
  };
  return <form action={submit}>
    {confirmDialog}
    <input type="hidden" name="kind" value={kind} /><input type="hidden" name="status" value={params.status} />
    <input type="hidden" name="sort" value={params.sort} /><input type="hidden" name="q" value={params.search} /><input type="hidden" name="page" value={params.page} />
    {selected.map(id => <input key={id} type="hidden" name="id" value={id} />)}
    <fieldset className="m-0 min-w-0 border-0 p-0" disabled={pending}>
      {selected.length > 0 && <div className="sticky top-0 z-10 mb-3 flex flex-wrap items-center gap-2 rounded-sm border bg-card p-3" role="region" aria-label="รายการที่เลือก">
        <p className="m-0 font-bold">เลือกไว้ {selected.length} รายการ</p>
        <button type="submit" name="act" value="import" className={`${primaryActionClass} ${small}`} onClick={event => reviewImport(event, selected)}>เอามาทั้งหมดที่เลือก</button>
        <button type="submit" name="act" value="skip" className={`${secondaryActionClass} ${small}`}>ไม่เอาทั้งหมดที่เลือก</button>
        <button type="button" className={`${secondaryActionClass} ${small}`} onClick={() => setSelected([])}>ล้างที่เลือก</button>
      </div>}
      {state.error && <p className="mb-3 rounded-sm bg-danger-tint p-3 text-danger-ink" role="alert">{state.error}</p>}
      <ul className="m-0 list-none p-0">{rows.map(row => <Row key={row.id} kind={kind} row={row} checked={selected.includes(row.id)} onToggle={() => toggle(row.id)}
        onImport={event => reviewImport(event, [row.id])} />)}</ul>
    </fieldset>
  </form>;
}

// Names what is about to land in the catalog; a long selection lists the first ten.
function importReview(kind: LegacyKind, picked: Pick<LegacyRow, "name" | "unit_label" | "group_size">[], count: number) {
  const names = picked.slice(0, 10).map(row => kind === "product" && row.unit_label ? `${row.name} (${row.unit_label})` : row.name);
  const more = count - names.length;
  return {
    title: `เอา${noun[kind]} ${count.toLocaleString("th-TH")} รายการเข้าหน้าสินค้าและผู้ขาย`, cancelLabel: "กลับไปดูก่อน", confirmLabel: "ยืนยัน เอามา", isDestructive: false,
    description: [
      `${names.join(" · ")}${more > 0 ? ` และอีก ${more.toLocaleString("th-TH")} รายการ` : ""}`,
      picked.some(row => row.group_size > 1) ? "ชื่อซ้ำแบบอื่นในกลุ่มเดียวกันจะถูกซ่อน" : "",
      "เอามาแล้วย้อนในหน้านี้ไม่ได้ ถ้าเอาผิดต้องไปปิดใช้งานที่หน้าสินค้าและผู้ขาย",
    ].filter(Boolean).join(" · "),
  };
}

function Row({ kind, row, checked, onToggle, onImport }: { kind: LegacyKind; row: LegacyRow; checked: boolean; onToggle: () => void;
  onImport: (event: MouseEvent<HTMLButtonElement>) => void }) {
  const folded = row.decision === null && row.group_imported_id !== null;
  const bought = `ซื้อ ${row.times_bought.toLocaleString("th-TH")} ครั้ง${row.last_bought ? ` · ล่าสุด ${formatThaiDate(row.last_bought)}` : ""}`;
  const price = kind === "product" && row.last_price_centi ? `ราคาล่าสุด ${formatUnitPrice(row.last_price_centi)} บาท`
    : kind === "supplier" && row.total_cents ? `ยอดซื้อรวม ${formatMoney(row.total_cents)} บาท` : null;
  const details = kind === "product" ? [row.unit_label, bought, price] : [bought, price];
  const contact = kind === "supplier" ? [row.tax_id && `เลขผู้เสียภาษี ${row.tax_id}`, row.contact, row.phone && `โทร ${row.phone}`] : [];
  const others = row.group_members;
  return <li className="flex flex-wrap items-start gap-3 border-t py-3">
    <div className="flex min-h-(--tap-min) w-8 items-center">{row.decision === null && !folded &&
      <input type="checkbox" className="size-5" checked={checked} onChange={onToggle} aria-label={`เลือก ${row.name}`} />}</div>
    <div className="min-w-0 flex-1 basis-60">
      <p className="m-0 font-bold break-words">{row.name}</p>
      <p className="m-0 text-sm text-muted-foreground">{details.filter(Boolean).join(" · ")}</p>
      {kind === "product" && (row.last_supplier || row.legacy_balance) && <p className="m-0 text-sm text-muted-foreground break-words">
        {[row.last_supplier && `ผู้ขายล่าสุด ${row.last_supplier}`,
          row.legacy_balance && `ระบบเก่าบันทึกว่าเหลือ ${Number(row.legacy_balance).toLocaleString("th-TH", { maximumFractionDigits: 3 })}${row.unit_label ? ` ${row.unit_label}` : ""}`,
        ].filter(Boolean).join(" · ")}</p>}
      {contact.some(Boolean) && <p className="m-0 text-sm text-muted-foreground break-words">{contact.filter(Boolean).join(" · ")}</p>}
      {kind === "supplier" && row.address && <p className="m-0 text-sm text-muted-foreground break-words">{row.address}</p>}
      {row.group_size > 1 && <details className="mt-1 text-sm">
        <summary className="min-h-(--tap-min) cursor-pointer py-2">ชื่อซ้ำ {row.group_size} แบบ</summary>
        <ul className="m-0 list-none pl-4">{others.map(member => <li key={member.id} className="break-words py-1">
          {member.name}{member.unit_label ? ` · ${member.unit_label}` : ""} · ซื้อ {member.times_bought.toLocaleString("th-TH")} ครั้ง
          {member.last_bought ? ` · ล่าสุด ${formatThaiDate(member.last_bought)}` : ""}{member.decision ? ` · ${memberState[member.decision]}` : ""}</li>)}</ul>
      </details>}
    </div>
    <div className="flex flex-wrap items-center gap-2">
      {row.decision === "imported" && <>
        <Status tone="success">เอามาแล้ว</Status>
        {row.catalog_id && <Link className={`${secondaryActionClass} ${small}`} prefetch={false} href={`/stock/catalog/${kind}s/${row.catalog_id}`}>ดู{noun[kind]}</Link>}
      </>}
      {row.decision === "skipped" && <>
        <Status tone="inactive">ไม่เอา</Status>
        <button type="submit" name="act" value={`unskip:${row.id}`} className={`${secondaryActionClass} ${small}`}>ยกเลิก</button>
      </>}
      {folded && <Status tone="inactive">ซ้ำกับที่เอามาแล้ว</Status>}
      {row.decision === null && !folded && <>
        <button type="submit" name="act" value={`import:${row.id}`} className={`${primaryActionClass} ${small}`} onClick={onImport}>เอามา</button>
        <button type="submit" name="act" value={`skip:${row.id}`} className={`${secondaryActionClass} ${small}`}>ไม่เอา</button>
      </>}
    </div>
  </li>;
}
