import Link from "next/link";
import { cn } from "@/lib/utils";
import type { ReactNode } from "react";
import type { SalesCase } from "@/lib/sales/models";
import type { CaseTab } from "@/lib/sales/case-progress";
import type { TaskName } from "@/lib/sales/tasks";
import * as styles from "./task-header-styles";
import { buttonVariants } from "@/components/ui/button";
import { ArrowLeft } from "lucide-react";

export const focusedDocumentTasks: readonly TaskName[] = ["contract-addendum", "issue-quotation", "prepare-contract", "edit-contract",
  "lock-contract", "unlock-contract", "sign-contract", "acceptance", "issue-invoice", "issue-booking-invoice", "issue-transfer-invoice", "receive-transfer-day", "prepare-instalment", "prepare-payment",
  "issue-design-invoice", "prepare-design-payment", "confirm-payment", "sign-property-contract",
  "booking-summary", "reserve", "transfer-amount", "receive-down-payment",
  "fix-receipt", "cancel-invoice", "issue-billing-note", "cancel-billing-note", "withdraw-payment", "edit-contact", "amend", "close", "change-unit", "release", "request-refund", "decide-refund", "pay-refund"];

export function usesFocusedTaskHeader(name: TaskName, isBkp: boolean) {
  return focusedDocumentTasks.includes(name) || (isBkp && name !== "accept-quotation");
}

export function TaskHeader({ sale, title, backTab, backLabel, phase, status, hasContext = true }: {
  sale: Pick<SalesCase, "id" | "code" | "customer_name">; title: string; backTab: CaseTab; backLabel: string;
  phase?: string; status?: ReactNode; hasContext?: boolean;
}) {
  return <header className={styles.header}>
    <nav className={styles.navigation} aria-label="การนำทางงาน">
      <Link className={cn(buttonVariants({ variant: "outline", size: "auto" }), "max-w-full shrink whitespace-normal text-start")} href={`/sales/${sale.id}?tab=${backTab}`} prefetch={false}><ArrowLeft aria-hidden="true" />{backLabel}</Link>
      <Link className={styles.overview} href={`/sales/${sale.id}?tab=overview`} prefetch={false}>ภาพรวมโครงการ</Link>
    </nav>
    <div className={styles.heading}>{phase && <p className={styles.phase}>{phase}</p>}
      <h1>{title}</h1>{hasContext && <p className={styles.context}>{sale.code} · {sale.customer_name}</p>}
    </div>
    {status && <div className={styles.status}>{status}</div>}
  </header>;
}
