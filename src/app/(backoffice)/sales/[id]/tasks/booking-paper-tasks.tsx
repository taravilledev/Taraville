import { confirmReservation, saveBookingSummary } from "../../adjustment-actions";
import { loadBookingDraft } from "../../documents/[id]/booking-draft";
import { loadPaperPanels, priceFields } from "./paper-panels";
import { ReservePaperForm } from "./reserve-paper-form";
import { SummaryPaperForm } from "./summary-paper-form";
import { idOf, type TaskData } from "./task-data";

/** The booking summary on its own paper; the plain form `BookingSummaryTask` is the one that opens over the contracts. */
export async function SummaryPaperTask(data: TaskData) {
  const { sale } = data;
  const [draft, { panels }] = await Promise.all([loadBookingDraft(sale.id), loadPaperPanels(data, { saleFields: [...priceFields, "land_area"],
    notes: { sale: "กระดาษที่กรอกอยู่จะเปลี่ยนตามทันที", unit: "กระดาษที่กรอกอยู่จะเปลี่ยนตามทันที" } })]);
  return <SummaryPaperForm action={saveBookingSummary.bind(null, idOf(sale))} facts={draft.facts} last={draft.summary} customer={draft.customer_snapshot} date={draft.document_date}
    isReserved={sale.status === "reserved"} panels={panels} />;
}

/** The reservation contract as it will be issued; the plain form `ReserveTask` is the one that opens over the sale contract. */
export async function ReservePaperTask(data: TaskData) {
  const { sale } = data, redo = "เปลี่ยนแล้วต้องทำสรุปการจองใหม่ ก่อนทำสัญญาจอง";
  const [draft, { panels }] = await Promise.all([loadBookingDraft(sale.id), loadPaperPanels(data, { notes: { sale: redo, unit: redo, summary: "สัญญาจองฉบับนี้จะเปลี่ยนตามทันที" } })]);
  if (!draft.summary) return null;
  return <ReservePaperForm action={confirmReservation.bind(null, { ...idOf(sale), summaryId: draft.summary_id })} caseId={sale.id} booking={{ ...draft.summary, property: draft.property }} needs={draft.needs}
    customer={draft.customer_snapshot} issuer={draft.issuer} date={draft.document_date} isReserved={sale.status === "reserved"} panels={panels} />;
}
