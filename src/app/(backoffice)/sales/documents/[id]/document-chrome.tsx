import { PrintButton } from "@/app/(backoffice)/leads/report/print-button";
import styles from "./document.module.css";
import { BackLink } from "@/components/back-link";

type Back = { href: string; label: string };
type Where = { caseId: string; kind: string; isBkp: boolean; isDesignInvoice: boolean; isTextAddendum: boolean };

// Back target by document kind. Both brands have a money tab (Taraville calls it การเงิน); only BKP has the other stage tabs.
export function backTarget({ caseId, kind, isBkp, isDesignInvoice, isTextAddendum }: Where): Back {
  const base = `/sales/${caseId}`;
  const money = isBkp ? "ขั้นรับชำระ" : "หน้าการเงิน";
  if (kind === "receipt") return { href: `${base}?tab=money#receipts`, label: money };
  if (kind === "invoice") return isBkp && isDesignInvoice ? { href: `${base}?tab=design`, label: "ขั้นออกแบบ" } : { href: `${base}?tab=money#schedule`, label: money };
  if (kind === "billing_note") return { href: `${base}?tab=money#billing-notes`, label: money };
  if (!isBkp || isTextAddendum) return { href: base, label: "งาน/รายการขาย" };
  if (kind === "quotation") return { href: `${base}?tab=quotation`, label: "ขั้นใบเสนอราคา" };
  if (kind === "contract") return { href: `${base}?tab=contract`, label: "ขั้นสัญญา" };
  return { href: base, label: "งาน/รายการขาย" };
}

// ponytail: the reservation contract has no paper yet — allow printing once the company form is in
export function DocumentBar({ back }: { back: Back }) {
  return <nav className={styles.controls} aria-label="เอกสาร"><BackLink href={back.href}>กลับ{back.label}</BackLink><PrintButton /></nav>;
}

export type DocumentStatus = { isSynthetic: boolean; state: string; cancelReason?: string | null };

// One bar above the paper; it prints with the paper, except "awaiting signature": that printout is the one the customer signs.
// Cancelled outranks awaiting signature, then draft, then test data.
export function DocumentStatusBar({ isSynthetic, state, cancelReason }: DocumentStatus) {
  const awaiting = state === "awaiting_signature" ? "รอลงนาม · ยังไม่เป็นสัญญาที่ลงนามแล้ว" : "";
  const printed = [isSynthetic ? "ข้อมูลทดสอบ · ไม่ใช่เอกสารธุรกรรมจริง" : "",
    state === "draft" ? "ร่างสัญญา · รอตรวจและล็อกเพื่อออกเลข" : "",
    state === "cancelled" ? `ยกเลิกแล้ว${cancelReason ? ` · ${cancelReason}` : ""}` : ""].filter(Boolean);
  if (!printed.length && !awaiting) return null;
  const tone = state === "cancelled" ? "cancelled" : awaiting ? "awaiting" : state === "draft" ? "draft" : "test";
  return <p role="status" className={styles.statusBar} data-tone={tone} data-screen-only={!printed.length || undefined}>
    {printed.join(" · ")}{awaiting && <span data-screen-only>{printed.length ? " · " : ""}{awaiting}</span>}
  </p>;
}
