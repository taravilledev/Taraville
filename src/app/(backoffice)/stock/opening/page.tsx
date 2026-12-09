import { Suspense } from "react";
import Link from "next/link";
import { randomUUID } from "node:crypto";
import { requireStockStaff } from "@/lib/supabase/staff";
import { stockCatalog } from "@/lib/stock/catalog";
import { openingState, type OpeningCount } from "@/lib/stock/opening";
import { formatThaiDate, satangToBaht } from "@/lib/stock/opening-input";
import { formatMoney } from "@/lib/sales/money";
import { PageSkeleton } from "@/app/(backoffice)/walkin/page-skeleton";
import { AppShell } from "@/app/(backoffice)/walkin/app-shell";
import { ActionForm } from "@/app/(backoffice)/walkin/action-form";
import { pageHeaderClass } from "@/components/page-header";
import { Panel } from "@/components/panel";
import { noticeClass } from "@/components/notice";
import { textActionClass } from "@/components/action-link-styles";
import { ReverseForm } from "../reverse-form";
import { confirmOpening, reverseOpening, saveOpeningDraft } from "./actions";
import { OpeningEditor } from "./opening-editor";

export const metadata = { title: "ยอดยกมา · สต็อก · Taraville Group", robots: { index: false, follow: false } };
export default function StockOpeningPage() {
  return <Suspense fallback={<PageSkeleton />}><StockOpening /></Suspense>;
}

function ReadOnlyLines({ count }: { count: OpeningCount }) {
  if (count.lines.length === 0) return <p className="text-muted-foreground">ไม่มีรายการ (คลังว่าง)</p>;
  return <div className="overflow-x-auto"><table className="w-full text-sm">
    <thead><tr className="text-left"><th>สินค้า</th><th>จำนวน</th><th>มูลค่าก่อน VAT</th><th>VAT</th></tr></thead>
    <tbody>{count.lines.map(line => <tr key={line.product_id} className="border-t">
      <td className="py-2 pr-2">{line.product_name}</td>
      <td className="py-2 pr-2">{Number(line.quantity).toFixed(line.qty_decimals)} {line.unit_label}</td>
      <td className="py-2 pr-2">{line.pre_vat_cents === null ? "-" : formatMoney(line.pre_vat_cents)}</td>
      <td className="py-2">{formatMoney(line.vat_cents)}</td>
    </tr>)}</tbody>
  </table></div>;
}

async function StockOpening() {
  const { supabase, staff } = await requireStockStaff();
  const state = staff.role === "executive" ? await openingState(supabase) : null;
  const back = <Link className={textActionClass} href="/stock" prefetch={false}>← สต็อก</Link>;
  if (!state) return <AppShell staff={staff}>{back}<Panel className="mt-4"><h1>ยอดยกมา</h1><p>ยอดยกมาจัดการได้เฉพาะผู้บริหาร</p></Panel></AppShell>;
  const { settings, confirmed, draft, last_reversed: reversed } = state;
  const catalog = await stockCatalog(supabase);
  const units = new Map((catalog?.units ?? []).map(unit => [unit.id, unit.label]));
  const products = (catalog?.products ?? []).filter(product => product.is_active)
    .map(product => ({ id: product.id, name: product.name, unit: units.get(product.unit_id) ?? "", decimals: product.qty_decimals }));
  const cutover = settings.cutover_date ? formatThaiDate(settings.cutover_date) : null;
  const viewing = draft ?? confirmed;
  const newDraft = (label: string) => <ActionForm action={saveOpeningDraft.bind(null, { id: null, version: null, requestId: randomUUID() })} label={label}>
    <input type="hidden" name="lines" value="[]" />
  </ActionForm>;
  return <AppShell staff={staff}>
    {back}
    <div className={`${pageHeaderClass} mt-2`}><div>
      <h1>ยอดยกมา {draft ? "ร่าง" : confirmed?.number ?? ""}</h1>
      <p>นับของในคลัง ณ วันสลับระบบ {cutover ?? "(ยังไม่ได้ตั้ง)"} · ใช้ได้ทีละชุด</p>
    </div></div>
    {!settings.cutover_date && <p className={`${noticeClass} mt-4`}>ยังไม่ได้ตั้งวันสลับระบบ · <Link className={textActionClass} href="/stock/settings" prefetch={false}>ตั้งที่หน้าตั้งค่าสต็อก</Link> ก่อนจึงจะยืนยันยอดยกมาได้</p>}
    {!confirmed && <p className={`${noticeClass} mt-4`}>ยังบันทึกบิลซื้อและเบิกสินค้าไม่ได้จนกว่าจะยืนยันยอดยกมา · คลังว่างก็ยืนยันได้โดยไม่ต้องมีรายการ</p>}
    {!confirmed && reversed?.reversed_at && <p className={`${noticeClass} mt-4`}>ยอดยกมา {reversed.number} กลับรายการแล้ว · {formatThaiDate(reversed.reversed_at)} โดย {reversed.reversed_by_name ?? "-"} · เหตุผล: {reversed.reversal_reason ?? "-"}</p>}
    <Panel className="mt-6">
      {draft && <>
        {confirmed && <p className="mb-4">นับใหม่แทน {confirmed.number} · ยืนยันชุดนี้แล้ว ระบบจะกลับรายการชุดเดิมให้</p>}
        <OpeningEditor products={products} replaces={confirmed?.number ?? null} canConfirm={Boolean(settings.cutover_date)}
          initial={draft.lines.map(line => ({ productId: line.product_id, quantity: Number(line.quantity).toFixed(line.qty_decimals),
            preVat: satangToBaht(line.pre_vat_cents), vat: line.vat_cents === "0" ? "" : satangToBaht(line.vat_cents) }))}
          save={saveOpeningDraft.bind(null, { id: draft.id, version: draft.version, requestId: randomUUID() })}
          confirm={confirmOpening.bind(null, { id: draft.id, version: draft.version, replacesId: confirmed?.id ?? null, requestId: randomUUID() })} />
      </>}
      {!draft && confirmed && <>
        <p>ยืนยันแล้ว {confirmed.confirmed_at ? formatThaiDate(confirmed.confirmed_at) : ""} โดย {confirmed.confirmed_by_name ?? "-"}</p>
        <p>รายการ {confirmed.line_count} · มูลค่าก่อน VAT {formatMoney(confirmed.pre_vat_total)}</p>
        <ReadOnlyLines count={confirmed} />
        <p className="mt-4 text-muted-foreground">วันสลับระบบล็อกแล้ว · แก้ยอดได้ด้วย &ldquo;นับใหม่แทนชุดนี้&rdquo;</p>
        <div className="flex flex-wrap items-start gap-3">
          {newDraft("นับใหม่แทนชุดนี้")}
          {confirmed.can_reverse && <ReverseForm id={confirmed.id} title={`กลับรายการยอดยกมา ${confirmed.number}`} action={reverseOpening}>
            <p className="m-0">ถ้านี่เป็นยอดยกมาชุดเดียว ระบบจะบันทึกบิลซื้อและเบิกสินค้าไม่ได้จนกว่าจะยืนยันยอดยกมาอีกครั้ง · วันสลับระบบยังล็อกอยู่ · เลขที่เดิมยังอยู่ในประวัติ</p>
            <p className="m-0">ถ้ามีการเบิกของจากล็อตของยอดยกมานี้ไปแล้ว ต้องกลับรายการใบเบิกนั้นก่อน</p>
          </ReverseForm>}
        </div>
      </>}
      {!viewing && newDraft("เริ่มนับยอดยกมา")}
    </Panel>
  </AppShell>;
}
