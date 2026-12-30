import Link from "next/link";
import { CheckCircle2, CircleAlert } from "lucide-react";
import { noticeClass } from "@/components/notice";
import { Status } from "@/components/status";
import { buttonVariants } from "@/components/ui/button";
import { WorkCard, WorkTable } from "@/components/work-card";
import { billingNoteReadiness, billingNoteState, issuerSettingsHref, type BillingNoteNeed } from "@/lib/sales/billing-note";
import { formatDate } from "@/lib/sales/date";
import type { FinancialDetail } from "@/lib/sales/financial-models";
import { formatMoney } from "@/lib/sales/money";
import { cn } from "@/lib/utils";
import { TaskLink, type SummaryData } from "./task-link";

const outline = buttonVariants({ variant: "outline", size: "auto" });
type Note = FinancialDetail["documents"][number];
type Need = { label: string; reason: string; /** The button, and what someone who may not open that page is told instead. */ go: { label: string; href: string }; ask?: string };

const needTexts = (caseId: string): Record<BillingNoteNeed["key"], Need> => ({
  contract: { label: "ลงนามสัญญา", reason: "งานเพิ่มวางบิลได้หลังมีสัญญาหลักแล้ว", go: { label: "ไปที่สัญญา", href: `/sales/${caseId}?tab=contract` } },
  issuer: { label: "ข้อมูลบริษัทผู้ออกใบ", reason: "ยังไม่ได้ตั้งค่า", go: { label: "ไปตั้งค่าบริษัท", href: issuerSettingsHref("BAAN_KUNAPAP", caseId) },
    ask: "ผู้บริหารเป็นคนตั้งค่า แจ้งให้เปิด ตั้งค่า > บริษัทผู้ออกเอกสาร > บ้านคุณภาพ" },
  accounts: { label: "บัญชีรับเงิน", reason: "ยังไม่ได้ใส่ ลูกค้าจะไม่รู้ว่าต้องโอนเข้าบัญชีไหน", go: { label: "ไปใส่บัญชีรับเงิน", href: issuerSettingsHref("BAAN_KUNAPAP", caseId) },
    ask: "ผู้บริหารเป็นคนใส่ แจ้งให้เปิด ตั้งค่า > บริษัทผู้ออกเอกสาร > บ้านคุณภาพ" },
});

/** Bills for work outside the contract (TV-1): why one cannot be issued yet, and the ones that were. */
export function BillingNoteCard({ data, isExecutive }: { data: SummaryData; isExecutive: boolean }) {
  const { sale, finance } = data;
  if (!finance) return null;
  const notes = finance.documents.filter(doc => doc.kind === "billing_note").reverse(); // the newest first
  const issued = notes.filter(note => note.state !== "cancelled"), cancelled = notes.filter(note => note.state === "cancelled");
  const needs = billingNoteReadiness({ status: sale.status, isIssuerReady: finance.issuer_ready, accountCount: finance.issuer?.payment_accounts.length ?? 0 });
  const state = billingNoteState({ status: sale.status, canIssue: !!sale.permissions["billing.issue"], needs, noteCount: issued.length });
  return <WorkCard id="billing-notes" title="ใบวางบิลงานเพิ่ม" note="งานที่ลูกค้าจ้างเพิ่มนอกสัญญา ยังไม่บันทึกรับเงินในระบบ และไม่ขึ้นในรายงานค้างชำระ"
    action={state === "ready" && <TaskLink data={data} name="issue-billing-note" variant="default" />}>
    {state === "cancelled" && <Says title="โครงการนี้ยกเลิกแล้ว จึงออกใบใหม่ไม่ได้" note="ใบที่ออกแล้วยังเปิดดูและยกเลิกได้" />}
    {state === "no-right" && <Says title="บัญชีของคุณออกใบวางบิลไม่ได้" note="ต้องมีสิทธิ์ “ออกใบแจ้งชำระ” แจ้งผู้บริหารให้เปิดสิทธิ์ที่ ตั้งค่า > สิทธิ์พนักงาน" />}
    {state === "missing" && <Missing needs={needs} caseId={sale.id} isExecutive={isExecutive} />}
    {state === "empty" && <div className="grid justify-items-start gap-3"><Says title="โครงการนี้ยังไม่มีใบวางบิลงานเพิ่ม" note="ใช้เมื่อลูกค้าจ้างงานนอกสัญญา เช่น รั้ว หรือหลังคาโรงรถ งวดตามสัญญาให้ใช้ใบแจ้งชำระด้านบน" />
      <TaskLink data={data} name="issue-billing-note" variant="default" /></div>}
    {issued.length > 0 && <NoteTable label="ใบวางบิลงานเพิ่ม" notes={issued} data={data} />}
    {cancelled.length > 0 && <details><summary className="flex min-h-(--tap-min) cursor-pointer items-center text-sm text-muted-foreground">ใบที่ยกเลิก ({cancelled.length})</summary>
      <NoteTable label="ใบวางบิลงานเพิ่มที่ยกเลิก" notes={cancelled} data={data} /></details>}
  </WorkCard>;
}

const Says = ({ title, note }: { title: string; note: string }) => <div><p className="font-semibold">{title}</p><p className="text-sm text-muted-foreground">{note}</p></div>;

function Missing({ needs, caseId, isExecutive }: { needs: BillingNoteNeed[]; caseId: string; isExecutive: boolean }) {
  const texts = needTexts(caseId);
  return <div className={cn(noticeClass, "grid gap-3")}><p className="font-semibold">ยังออกใบไม่ได้ ขาดอีก {needs.filter(need => !need.isDone).length} อย่าง</p>
    <ul className="m-0 grid list-none gap-3 p-0">{needs.map(({ key, isDone }) => {
      const { label, reason, go, ask } = texts[key], canGo = isExecutive || !ask;
      return <li key={key} className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {isDone ? <CheckCircle2 size={20} className="shrink-0 text-success-ink" aria-label="ครบแล้ว" /> : <CircleAlert size={20} className="shrink-0" aria-label="ยังขาด" />}
        <div className="min-w-0 flex-1 basis-48 text-foreground"><strong className="font-semibold">{label}</strong>{!isDone && <span className="block text-sm">{reason}{!canGo && <span className="block">{ask}</span>}</span>}</div>
        {!isDone && canGo && <Link className={outline} href={go.href} prefetch={false}>{go.label}</Link>}
      </li>;
    })}</ul></div>;
}

function NoteTable({ label, notes, data }: { label: string; notes: Note[]; data: SummaryData }) {
  return <WorkTable label={label} head={<><th scope="col">เลขที่และรายการ</th><th scope="col">วันที่</th><th scope="col" data-amount>จำนวนเงิน</th><th scope="col">สถานะ</th><th scope="col"><span className="sr-only">จัดการ</span></th></>}>
    {notes.map(note => { const others = (note.item_count ?? 1) - 1; return <tr key={note.id}>
      <th scope="row"><strong className="font-semibold">{note.number}</strong><small>{note.first_item_title}{others > 0 && ` และอีก ${others} รายการ`}</small></th>
      <td>{formatDate(note.document_date)}</td><td data-amount>{formatMoney(note.amount_cents ?? "0")}</td>
      <td>{note.state === "cancelled" ? <Status tone="inactive">ยกเลิกแล้ว</Status> : <Status tone="progress">ออกใบแล้ว</Status>}</td>
      <td><div className="flex flex-wrap items-center gap-2"><Link className={outline} href={`/sales/documents/${note.id}`} prefetch={false}>เปิดดูและพิมพ์</Link>
        <TaskLink data={data} name="cancel-billing-note" row={note.id}>ยกเลิกใบ</TaskLink></div></td>
    </tr>; })}
  </WorkTable>;
}
