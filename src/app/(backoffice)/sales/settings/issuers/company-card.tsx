import { Drawer } from "@/components/drawer";
import { buttonVariants } from "@/components/ui/button";
import { panelClass } from "@/components/panel";
import { cn } from "@/lib/utils";
import { CompanyForm } from "./company-form";
import type { Brand, Issuer } from "./issuer-data";
import { Pencil } from "lucide-react";

const rows = [["ชื่อนิติบุคคล / ผู้ออกเอกสาร", "legal_name"], ["เลขประจำตัวผู้เสียภาษี", "tax_id"], ["ที่อยู่", "address"], ["ข้อมูลติดต่อ", "contact"], ["ผู้มีอำนาจลงนาม", "signer_name"]] as const;

/** Company facts plus a drawer to edit them. */
export function CompanyCard({ brand, brandName, issuer, requestId, caseId }: { brand: Brand; brandName: string; issuer?: Issuer; requestId: string; caseId?: string }) {
  return <section className={cn(panelClass, "grid min-w-0 gap-4")}>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="!m-0">ข้อมูลบริษัท · {brandName}</h2>
      {/* key: a saved version remounts the drawer closed, since the redirect keeps the same URL. */}
      <Drawer key={issuer?.version ?? 0} name="issuer-company" title="แก้ไขข้อมูลบริษัท"
        trigger={<button type="button" className={buttonVariants({ variant: "outline", size: "auto" })}><Pencil aria-hidden="true" />แก้ไขข้อมูลบริษัท</button>}>
        <CompanyForm brand={brand} issuer={issuer} requestId={requestId} caseId={caseId} />
      </Drawer>
    </div>
    <dl className="m-0 grid grid-cols-2 gap-x-6 gap-y-3 max-[640px]:grid-cols-1 [&_dd]:m-0 [&_dd]:[overflow-wrap:anywhere] [&_dt]:text-sm [&_dt]:text-muted-foreground">
      {rows.map(([label, key]) => <div key={key} className={key === "address" ? "col-span-full" : undefined}>
        <dt>{label}</dt><dd className="whitespace-pre-line">{issuer?.[key] || "—"}</dd>
      </div>)}
    </dl>
  </section>;
}
