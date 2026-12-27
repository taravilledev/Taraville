import { randomUUID } from "node:crypto";
import type { Lead } from "@/lib/walkin/models";
import { CLOSE_REASON_LABELS, closeReasonsFor } from "@/lib/walkin/lead-stage";
import { ActionForm } from "./action-form";
import { CloseLeadDialog } from "./close-lead-dialog";
import { closeLead, reopenLead } from "./status-actions";
import { formatDate } from "./privacy-controls";

type CloseInfo = { text: string | null; by: string | null } | null;
const context = (lead: Lead) => ({ id: lead.id, version: lead.version, requestId: randomUUID() });

/** Grey band at the top of a closed Lead: reason, who and when. One click reopens it; the hidden field is the confirmation the action still requires. */
export function ClosedBand({ lead, info, canReopen }: { lead: Lead; info: CloseInfo; canReopen: boolean }) {
  if (!lead.closed_at || !lead.closed_reason) return null;
  return <div role="note" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-secondary px-4 py-3 text-sm text-muted-foreground">
    <p className="m-0"><strong className="font-semibold text-foreground">Lead นี้ปิดแล้ว</strong> · เหตุผล: {CLOSE_REASON_LABELS[lead.closed_reason]}{info?.text ? ` · ${info.text}` : ""} · โดย {info?.by ?? "เจ้าหน้าที่อื่น"} · {formatDate(lead.closed_at)}</p>
    {canReopen && <ActionForm action={reopenLead.bind(null, context(lead))} label="เปิด Lead อีกครั้ง" inline>
      <input type="hidden" name="confirm_operation" value="on" />
    </ActionForm>}
  </div>;
}

/** The reason dialog, opened from the Lead's menu by the id of its hidden opener. */
export function CloseLead({ lead, openerId, openWorkCount, hasCompletedSale }: { lead: Lead; openerId: string; openWorkCount: number; hasCompletedSale: boolean }) {
  return <CloseLeadDialog action={closeLead.bind(null, context(lead))} name={`${lead.first_name} ${lead.last_name}`} openerId={openerId}
    openWorkCount={openWorkCount} reasons={closeReasonsFor(lead.brand, hasCompletedSale).map(code => ({ code, label: CLOSE_REASON_LABELS[code] }))} />;
}
