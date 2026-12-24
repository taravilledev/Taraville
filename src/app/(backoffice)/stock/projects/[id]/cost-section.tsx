import Link from "next/link";
import { Panel } from "@/components/panel";
import { Status } from "@/components/status";
import { textActionClass } from "@/components/action-link-styles";
import { tabLinksClass } from "@/components/tab-links";
import { statCardsClass } from "@/components/stat-cards";
import { costGroupLabel } from "@/lib/stock/cost-view";
import { signedMoney } from "@/lib/stock/bill-labels";
import { formatThaiDate } from "@/lib/stock/opening-input";
import type { ProjectCost, ProjectDocument } from "@/lib/stock/project-cost";

const LIST_LIMIT = 200; // matches the limit in stock_project_cost
const docHref = (kind: "issue" | "bill" | "payment", id: string) => kind === "issue" ? `/stock/slips/${id}` : kind === "payment" ? `/costs/payments/${id}` : `/stock/bills/${id}`;
const plus = (a: string, b: string) => String(BigInt(a) + BigInt(b));

/** `plot` is the `?plot=` value: "" (all), "none" (rows without a plot) or a plot id. */
export function CostSection({ projectId, cost, plot }: { projectId: string; cost: ProjectCost; plot: string }) {
  const tabs = [{ value: "", label: "ทุกแปลง" }, ...cost.plots.map(item => ({ value: item.plot_id ?? "none", label: item.plot_name ?? "ไม่ระบุแปลง" }))];
  const current = tabs.some(tab => tab.value === plot) ? plot : "";
  const sums = current === "" ? cost.totals : cost.plots.find(item => (item.plot_id ?? "none") === current)!;
  const rows = cost.rows.filter(row => current === "" || (row.plot_id ?? "none") === current);
  const href = (value: string) => value ? `/stock/projects/${projectId}?plot=${value}` : `/stock/projects/${projectId}`;
  return <Panel className="mt-6 min-w-0">
    <h2>ต้นทุนโครงการ</h2>
    <p className="mb-4 text-sm text-muted-foreground">จากบิลซื้อที่ส่งตรงหน้างาน การเบิกจากคลัง และค่าใช้จ่ายที่บันทึกไว้ ไม่รวมรายการที่กลับแล้ว <Link href={`/costs?project=${projectId}`} prefetch={false}>ดูแยกค่าแรง ค่าวัสดุ</Link></p>
    {cost.row_count === 0 && cost.plots.length === 0 ? <p className="text-muted-foreground">ยังไม่มีต้นทุนในโครงการนี้</p> : <>
      <nav className={tabLinksClass} aria-label="เลือกแปลง">
        {tabs.map(tab => <Link key={tab.value} href={href(tab.value)} aria-current={tab.value === current ? "page" : undefined} prefetch={false}>{tab.label}</Link>)}
      </nav>
      <dl className={`${statCardsClass} mt-4 min-[641px]:grid-cols-5`}>
        <div><dt>{costGroupLabel.labour}</dt><dd>{signedMoney(sums.labour_cents)}</dd></div>
        <div><dt>{costGroupLabel.material}</dt><dd>{signedMoney(sums.material_cents)}</dd></div>
        <div><dt>{costGroupLabel.other}</dt><dd>{signedMoney(sums.other_cents)}</dd></div>
        <div><dt>ส่วนลด</dt><dd>{signedMoney(sums.discount_cents)}</dd></div>
        <div><dt>รวมก่อน VAT</dt><dd>{signedMoney(sums.pre_vat_cents)}</dd></div>
      </dl>
      <p className="mt-2 text-sm text-muted-foreground">VAT {signedMoney(sums.vat_cents)} · จ่ายจริง {signedMoney(sums.paid_cents)}{sums.unpaid_cents !== "0" && ` · รอจ่าย ${signedMoney(sums.unpaid_cents)}`}</p>
      <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[40rem] text-sm">
        <thead><tr className="text-left"><th>วันที่</th><th>เอกสาร</th><th>รายการ</th><th>แปลง</th><th>ก่อน VAT</th><th>VAT</th><th>รวม</th></tr></thead>
        <tbody>{rows.map(row => <tr key={row.id} className="border-t align-top">
          <td className="py-2 pr-2">{formatThaiDate(row.created_at)}</td>
          <td className="py-2 pr-2"><Link className={textActionClass} prefetch={false} href={docHref(row.doc_kind, row.doc_id)}>{row.doc_number ?? "รายการจ่าย"}</Link></td>
          <td className="py-2 pr-2">{row.doc_kind === "issue" ? "ใบเบิก" : row.doc_kind === "payment" ? "จ่ายเงิน" : "บิลซื้อ"} · {row.label ?? "-"}</td>
          <td className="py-2 pr-2">{row.plot_name ?? "-"}</td>
          <td className="py-2 pr-2">{signedMoney(row.pre_vat_cents)}</td>
          <td className="py-2 pr-2">{signedMoney(row.vat_cents)}</td>
          <td className="py-2">{signedMoney(plus(row.pre_vat_cents, row.vat_cents))}</td>
        </tr>)}</tbody>
      </table></div>
      {cost.row_count > LIST_LIMIT && <p className="mt-3 text-sm text-muted-foreground">แสดง {LIST_LIMIT} รายการล่าสุดจาก {cost.row_count}</p>}
      <p className="mt-3 text-sm text-muted-foreground">ทุกช่องเป็นยอดก่อน VAT · VAT แสดงแยกเพราะบริษัทขอคืนได้ · หน้าค่าใช้จ่ายก่อสร้างแสดงยอดรวม VAT หลังหัก ณ ที่จ่าย ตัวเลขจึงต่างกัน</p>
    </>}
  </Panel>;
}

export function DocumentsSection({ documents }: { documents: ProjectDocument[] }) {
  return <Panel className="mt-6 min-w-0">
    <h2>บิลและใบเบิกของโครงการนี้</h2>
    {documents.length === 0 ? <p className="text-muted-foreground">ยังไม่มีบิลหรือใบเบิก</p> : <div className="overflow-x-auto"><table className="w-full min-w-[32rem] text-sm">
      <thead><tr className="text-left"><th>เลขที่</th><th>ประเภท</th><th>วันที่</th><th>แปลง</th><th>สถานะ</th></tr></thead>
      <tbody>{documents.map(doc => <tr key={`${doc.doc_kind}-${doc.id}`} className="border-t align-top">
        <td className="py-2 pr-2"><Link className={textActionClass} prefetch={false} href={docHref(doc.doc_kind, doc.id)}>{doc.number}</Link></td>
        <td className="py-2 pr-2">{doc.doc_kind === "issue" ? "ใบเบิก" : "บิลซื้อ"}</td>
        <td className="py-2 pr-2">{formatThaiDate(doc.date)}</td>
        <td className="py-2 pr-2">{doc.plot_names.length > 0 ? doc.plot_names.join(", ") : "-"}</td>
        <td className="py-2">{doc.reversed ? <Status tone="inactive">ยกเลิกแล้ว</Status> : <Status tone="success">ยืนยันแล้ว</Status>}</td>
      </tr>)}</tbody>
    </table></div>}
  </Panel>;
}
