import { collectionSummary, designOwed } from "@/lib/sales/finance-collection";
import { formatMoney } from "@/lib/sales/money";
import { formatDate } from "@/lib/sales/date";
import { TaskLink, type SummaryData } from "./task-link";
import { Status } from "@/components/status";
import { WorkActions, WorkCard, WorkFacts } from "@/components/work-card";

/** ส่งมอบบ้าน (BKP): every stage accepted, then the day the house was handed over, then an executive closes the project (ADR 0097). */
export function BkpHandoverSection({ data }: { data: SummaryData }) {
  const { sale, finance, agreement } = data;
  if (!finance || !agreement) return null;
  if (sale.status === "cancelled") return <WorkCard title="ส่งมอบบ้าน" note="โครงการนี้ยกเลิกแล้ว ไม่มีการส่งมอบบ้าน" />;
  if (sale.status !== "contracted" && sale.status !== "completed") return <WorkCard title="ส่งมอบบ้าน" note="ยังไม่ถึงวันส่งมอบ ขั้นนี้เริ่มหลังเซ็นสัญญา" />;
  const toAccept = agreement.instalments.filter(row => row.is_active && row.needs_acceptance);
  const accepted = toAccept.filter(row => row.accepted_at != null).length;
  const { contractRemaining: owed } = collectionSummary(finance, agreement);
  const feeOwed = designOwed(sale.status, finance, agreement);
  const note = sale.status === "completed" ? undefined
    : accepted < toAccept.length ? "ตรวจรับงานให้ครบทุกงวดก่อน จึงบันทึกวันส่งมอบบ้านได้"
    : !sale.handover_date ? "ตรวจรับงานครบแล้ว บันทึกวันส่งมอบได้เมื่อส่งมอบบ้านให้ลูกค้าแล้ว"
    : !agreement.is_settled ? "ส่งมอบบ้านแล้ว รับชำระให้ครบก่อน ผู้บริหารจึงปิดโครงการได้"
    : `ส่งมอบและ${feeOwed ? "รับเงินตามสัญญา" : "รับชำระ"}ครบแล้ว ${sale.can_complete ? "ปิดโครงการได้" : "รอผู้บริหารปิดโครงการ"}${feeOwed ? " แต่ค่าออกแบบยังค้าง" : ""}`;
  return <WorkCard id="handover" title="ส่งมอบบ้าน" note={note} status={sale.status === "completed" && <Status tone="success">ปิดโครงการแล้ว</Status>}>
    <WorkFacts rows={[["วันส่งมอบบ้าน", sale.handover_date ? formatDate(sale.handover_date) : "—"],
      ["ตรวจรับงานแล้ว", toAccept.length ? `${accepted}/${toAccept.length} งวด` : "—"], ["ยอดค้างตามสัญญา", owed === null ? "—" : formatMoney(owed)],
      // It does not block closing (ADR 0076), and closing cannot be undone, so it is said here.
      ...(feeOwed ? [["ค่าออกแบบค้าง", formatMoney(feeOwed)] as [string, string]] : [])]} />
    <WorkActions><TaskLink data={data} name="record-handover" /><TaskLink data={data} name="complete-case" /></WorkActions>
  </WorkCard>;
}
