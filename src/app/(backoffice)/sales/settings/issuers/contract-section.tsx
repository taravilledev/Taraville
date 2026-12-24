import Link from "next/link";
import { Panel } from "@/components/panel";
import { Status, type StatusTone } from "@/components/status";
import { buttonVariants } from "@/components/ui/button";
import { blankClauseNumbers } from "@/lib/sales/contract-clauses";
import type { Issuer } from "./issuer-data";
import { Pencil } from "lucide-react";

export function contractStatus(issuer?: Issuer): { tone: StatusTone; label: string } {
  if (!issuer?.contract_text.trim()) return { tone: "waiting", label: "มีข้อความตั้งต้นแล้ว · รอตรวจและบันทึก" };
  const blanks = blankClauseNumbers(issuer.contract_text);
  if (blanks.length > 0) return { tone: "waiting", label: `ใช้งานได้ · ข้อ ${blanks.join(", ")} มีช่องให้เขียนมือ` };
  return { tone: "success", label: "ใช้งานได้ · ไม่ต้องอนุมัติ" };
}

export function ContractSection({ brandName, issuer, editHref }: { brandName: string; issuer?: Issuer; editHref: string }) {
  const status = contractStatus(issuer);
  return <Panel className="grid min-w-0 gap-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="grid gap-1"><h2 className="!m-0">ข้อความสัญญามาตรฐาน (ข้อ 4–13)</h2><Status tone={status.tone}>{status.label}</Status></div>
      <Link href={editHref} className={buttonVariants({ variant: "outline", size: "auto" })}><Pencil aria-hidden="true" />แก้ข้อความสัญญา</Link>
    </div>
    {issuer?.contract_text.trim() && <pre className="m-0 line-clamp-6 max-h-48 overflow-hidden whitespace-pre-wrap rounded-sm bg-secondary p-4 font-sans text-sm [overflow-wrap:anywhere]">{issuer.contract_text}</pre>}
    <p className="m-0 text-sm text-muted-foreground">ใช้กับสัญญาของ{brandName}</p>
  </Panel>;
}
