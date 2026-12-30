import { Pencil } from "lucide-react";
import { Drawer } from "@/components/drawer";
import { panelClass } from "@/components/panel";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { AccountsForm } from "./accounts-form";
import type { Brand, Issuer } from "./issuer-data";

/** Where customers pay a billing note, plus a drawer to edit it. */
export function AccountsCard({ brand, issuer, requestId, caseId }: { brand: Brand; issuer?: Issuer; requestId: string; caseId?: string }) {
  const accounts = issuer?.payment_accounts ?? [];
  return <section className={cn(panelClass, "grid min-w-0 gap-4")}>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h2 className="!m-0">บัญชีรับเงิน</h2><p className="m-0 text-sm text-muted-foreground">พิมพ์บนใบวางบิลที่ออกหลังจากนี้</p></div>
      {/* key: a saved version remounts the drawer closed, since the redirect keeps the same URL. */}
      {issuer && <Drawer key={issuer.version} name="issuer-accounts" title="แก้ไขบัญชีรับเงิน"
        trigger={<button type="button" className={buttonVariants({ variant: "outline", size: "auto" })}><Pencil aria-hidden="true" />แก้ไขบัญชีรับเงิน</button>}>
        <AccountsForm brand={brand} issuer={issuer} requestId={requestId} caseId={caseId} />
      </Drawer>}
    </div>
    {!issuer ? <p className="m-0 text-muted-foreground">บันทึกข้อมูลบริษัทด้านบนก่อน แล้วจึงใส่บัญชีรับเงินได้</p> : <>
      {accounts.length ? <ul className="m-0 grid list-none gap-3 p-0">{accounts.map((account, index) => <li key={index} className="min-w-0 wrap-anywhere">
        <strong className="block font-semibold">{account.bank} · <span className="tabular-nums">{account.account_number}</span></strong>{account.account_name}
      </li>)}</ul> : <p className="m-0 text-muted-foreground">ยังไม่มีบัญชีรับเงิน จึงยังออกใบวางบิลงานเพิ่มไม่ได้</p>}
      <dl className="m-0 [&_dd]:m-0 [&_dt]:text-sm [&_dt]:text-muted-foreground"><dt>ติดต่อเรื่องการชำระเงิน</dt><dd className="wrap-anywhere">{issuer.payment_contact || "—"}</dd></dl>
    </>}
  </section>;
}
