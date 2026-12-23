import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { randomUUID } from "node:crypto";
import { requireStockStaff } from "@/lib/supabase/staff";
import { stockAccess } from "@/lib/stock/access";
import { stockBill, type Bill } from "@/lib/stock/bills";
import { billStateLabel, signedMoney, vatModeLabel } from "@/lib/stock/bill-labels";
import { formatThaiDate } from "@/lib/stock/opening-input";
import { formatUnitPrice } from "@/lib/stock/unit-price";
import { PageSkeleton } from "@/app/(backoffice)/walkin/page-skeleton";
import { AppShell } from "@/app/(backoffice)/walkin/app-shell";
import { ForbiddenNotice } from "@/components/forbidden-notice";
import { pageHeaderClass } from "@/components/page-header";
import { Panel } from "@/components/panel";
import { Status } from "@/components/status";
import { noticeClass } from "@/components/notice";
import { primaryActionClass, secondaryActionClass, textActionClass } from "@/components/action-link-styles";
import { ReverseForm } from "../../reverse-form";
import { attachBillFile, confirmBill, deleteBillDraft, detachBillFile, reverseBill, saveBillDraft } from "../actions";
import { BillEditor } from "../bill-editor";
import { EvidenceFiles } from "../../evidence-files";
import { canUseBills, editorBill, editorSetup } from "../setup";

export const metadata = { title: "บิลซื้อ · สต็อก · Taraville Group", robots: { index: false, follow: false } };
export default function BillPage({ params }: { params: Promise<{ id: string }> }) {
  return <Suspense fallback={<PageSkeleton />}><BillContent params={params} /></Suspense>;
}

const qty = (value: string | null, decimals: number | null) => value === null ? "" : Number(value).toFixed(decimals ?? 0);

function ReadOnly({ bill }: { bill: Bill }) {
  const effects = bill.effects;
  return <>
    <Panel className="mt-6">
      {bill.reversed_at
        ? <div className={noticeClass}>
          <p className="m-0">กลับรายการแล้ว · {formatThaiDate(bill.reversed_at)} โดย {bill.reversed_by_name ?? "-"} · ล็อตในคลังถูกดึงออก ใบเบิกอัตโนมัติถูกยกเลิก และต้นทุนถูกหักออกแล้ว · คีย์บิลใหม่ได้ที่ <Link className={textActionClass} prefetch={false} href="/stock/bills/new">“บันทึกบิลถัดไป”</Link></p>
          <p className="m-0">เหตุผล: {bill.reversal_reason ?? "-"}</p>
        </div>
        : <p className={noticeClass}>ยืนยันบิล {bill.number} แล้ว</p>}
      <dl className="mt-3 text-sm">
        <div>ผู้ขาย {bill.supplier_name} · เลขที่บิลของผู้ขาย {bill.supplier_bill_no}</div>
        <div>วันที่บิล {bill.bill_date ? formatThaiDate(bill.bill_date) : "-"} · VAT {bill.vat_mode ? vatModeLabel[bill.vat_mode] : "-"}{bill.vat_mode && bill.vat_mode !== "none" && ` (${bill.vat_rate_bp / 100}%)`}</div>
        <div>ยืนยันโดย {bill.confirmed_by_name ?? "-"} {bill.confirmed_at ? formatThaiDate(bill.confirmed_at) : ""}</div>
        {bill.duplicate_acknowledged && <div>เลขบิลซ้ำ · ยืนยันแล้วว่าไม่ใช่บิลเดียวกัน</div>}
        {bill.late_post_reason && <div>เหตุผลที่ลงบิลย้อนหลัง: {bill.late_post_reason}</div>}
      </dl>
    </Panel>
    {effects && <Panel className="mt-4"><h2>ผลของการยืนยัน</h2><ul>
      {effects.lots.length > 0 && <li>เข้าคลัง {effects.lots.filter(lot => !lot.project_code).length} ล็อต · {effects.lots.filter(lot => !lot.project_code).map(lot => `${lot.product_name} ${qty(lot.quantity, lot.qty_decimals)} ${lot.unit_label}`).join(", ") || "-"}</li>}
      {effects.slips.map(slip => <li key={slip.id}>ออกใบเบิกอัตโนมัติ <Link className={textActionClass} prefetch={false} href={`/stock/slips/${slip.id}`}>{slip.number}</Link> ให้ {slip.project_code} · {slip.lines.map(line => `${line.product_name} ${qty(line.quantity, line.qty_decimals)} ${line.unit_label}`).join(", ")}</li>)}
      {effects.costs.map(cost => <li key={cost.project_id ?? "warehouse"}>ลงต้นทุน {cost.project_code ?? "ค่าใช้จ่ายคลัง"} · {signedMoney(cost.pre_vat_cents)} บาท</li>)}
    </ul></Panel>}
    <Panel className="mt-4"><h2>รายการในบิล</h2><div className="overflow-x-auto"><table className="w-full text-sm">
      <thead><tr className="text-left"><th>ประเภท</th><th>รายการ</th><th>จำนวน</th><th>ราคา/หน่วย</th><th>ปลายทาง</th><th>จำนวนเงิน</th></tr></thead>
      <tbody>{bill.lines.map(line => <tr key={line.id} className="border-t">
        <td className="py-2 pr-2">{line.kind === "material" ? "วัสดุ" : line.kind === "expense" ? "ค่าใช้จ่าย" : "ส่วนลด"}</td>
        <td className="py-2 pr-2">{line.product_name ?? line.expense_category_label ?? "ส่วนลด"}</td>
        <td className="py-2 pr-2">{line.quantity === null ? "" : `${qty(line.quantity, line.qty_decimals ?? 3)} ${line.unit_label ?? ""}`}</td>
        <td className="py-2 pr-2">{line.unit_price_centi ? formatUnitPrice(line.unit_price_centi) : ""}</td>
        <td className="py-2 pr-2">{line.project_code ?? "คลัง"}{line.plot_name ? ` · ${line.plot_name}` : ""}</td>
        <td className="py-2">{line.posting === "excluded_pre_cutover" ? "นับในยอดยกมาแล้ว" : line.line_cents ? signedMoney(line.line_cents) : "-"}
          {line.exclusion_override_reason && <p className="m-0 text-muted-foreground">นับเข้าคลัง: {line.exclusion_override_reason}</p>}</td>
      </tr>)}</tbody>
    </table></div>
      {bill.totals && <dl className="mt-3 text-sm">
        <div>ยอดก่อน VAT {signedMoney(bill.totals.pre_vat_cents)}</div>
        <div>VAT ตามบิล {signedMoney(bill.totals.invoice_vat_cents)}</div>
        <div className="font-medium">รวมทั้งบิล {signedMoney(bill.totals.total_cents)}</div>
      </dl>}
    </Panel>
    <BillPhotos bill={bill} />
    <div className="mt-4 flex flex-wrap gap-2">
      <Link className={primaryActionClass} href="/stock/bills/new" prefetch={false}>บันทึกบิลถัดไป</Link>
      <Link className={secondaryActionClass} href="/stock/bills" prefetch={false}>ไปที่รายการบิล</Link>
    </div>
    {bill.can_reverse && <div className="mt-4"><ReverseForm id={bill.id} title={`กลับรายการบิล ${bill.number}`} action={reverseBill}>
      <p className="m-0">ระบบจะดึงของออกจากคลัง ยกเลิกใบเบิกอัตโนมัติ {effects?.slips.map(slip => slip.number).join(", ") || "(ไม่มี)"} และหักต้นทุนที่ลงไว้ เลขที่เดิมยังอยู่ในประวัติ · แล้วค่อยคีย์บิลใหม่</p>
      <p className="m-0">ถ้ามีการเบิกจากล็อตของบิลนี้ไปแล้ว ต้องกลับรายการใบเบิกนั้นก่อน</p>
    </ReverseForm></div>}
  </>;
}

async function BillContent({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await requireStockStaff();
  const { supabase, staff } = session;
  const access = await stockAccess(supabase);
  if (!access || !canUseBills(access)) return <AppShell staff={staff}>
    <ForbiddenNotice need="ดูบิลซื้อได้เฉพาะผู้ที่ได้รับสิทธิ์งานสต็อก" ask="ต้องมีสิทธิ์ “ทำและยืนยันบิลซื้อ” และ “ดูต้นทุนและยอดเงินในบิลซื้อ” · ขอให้ผู้บริหารตั้งสิทธิ์ให้" backHref="/stock" backLabel="กลับหน้าสต็อก" />
  </AppShell>;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const bill = await stockBill(supabase, id);
  if (!bill) notFound();
  const draft = bill.state === "draft";
  const setup = draft ? { ...(await editorSetup(session, access)), cutoverDate: bill.cutover_date } : null;
  return <AppShell staff={staff}>
    <Link className={textActionClass} href="/stock/bills" prefetch={false}>← บิลซื้อ</Link>
    <div className={`${pageHeaderClass} mt-2`}>
      <div><h1>{bill.number ?? "บิลซื้อ (ร่าง)"}</h1><p>{bill.supplier_name ?? "ยังไม่เลือกผู้ขาย"}</p></div>
      <Status tone={draft ? "waiting" : bill.state === "confirmed" ? "success" : "inactive"}>{billStateLabel[bill.state]}</Status>
    </div>
    {setup ? <Panel className="mt-6"><BillEditor setup={setup} bill={editorBill(bill)}
      save={saveBillDraft.bind(null, { id: bill.id, version: bill.version, requestId: randomUUID() })}
      remove={deleteBillDraft.bind(null, { id: bill.id, version: bill.version, requestId: randomUUID() })}
      confirm={confirmBill.bind(null, { id: bill.id, version: bill.version, requestId: randomUUID() })} /></Panel>
      : <ReadOnly bill={bill} />}
    {setup && <BillPhotos bill={bill} />}
  </AppShell>;
}

function BillPhotos({ bill }: { bill: Bill }) {
  return <EvidenceFiles title="รูปบิล" page={`/stock/bills/${bill.id}`} ownerId={bill.id} folder="bill" isReasonRequired={bill.state === "confirmed"}
    files={bill.files} canAttach={bill.can_attach} canDetach={bill.can_detach} attachFile={attachBillFile} detachFile={detachBillFile} />;
}
