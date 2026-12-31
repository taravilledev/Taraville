"use client";

import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Plus } from "lucide-react";
import { ActionForm } from "@/app/(backoffice)/walkin/action-form";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { RemoveButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { accountFields, accountLimits, knownBanks, maxAccounts, paymentContactMax, type AccountField, type PaymentAccount } from "@/lib/sales/billing-note";
import { saveIssuer } from "../../money-actions";
import type { Brand, Issuer } from "./issuer-data";
import { PreservedFields } from "./preserved-fields";

const labels: Record<AccountField, string> = { bank: "ธนาคาร", account_name: "ชื่อบัญชี", account_number: "เลขที่บัญชี" };
const blank: PaymentAccount = { bank: "", account_name: "", account_number: "" };

/** The accounts customers pay a billing note into. It re-posts the company's own facts untouched. */
export function AccountsForm({ brand, issuer, requestId, caseId }: { brand: Brand; issuer: Issuer; requestId: string; caseId?: string }) {
  const [accounts, setAccounts] = useState<PaymentAccount[]>(issuer.payment_accounts.length ? issuer.payment_accounts : [blank]);
  const list = useRef<HTMLDivElement>(null);
  function reshape(next: PaymentAccount[], focus: number) {
    flushSync(() => setAccounts(next)); // the row to focus is drawn by this change
    const banks = list.current?.querySelectorAll<HTMLElement>("[data-bank]");
    (banks?.[Math.min(focus, banks.length - 1)] ?? list.current?.querySelector<HTMLElement>("[data-add]"))?.focus();
  }
  return <ActionForm action={saveIssuer.bind(null, { brand, version: issuer.version, requestId, caseId })} label="บันทึกบัญชีรับเงิน">
    <PreservedFields issuer={issuer} />
    <input type="hidden" name="payment_accounts" value={JSON.stringify(accounts)} />
    <div ref={list} className="grid gap-4">
      <p className="m-0 text-sm text-muted-foreground">เลือกธนาคารจากรายการ ใบวางบิลจะมีโลโก้และสีของธนาคาร ธนาคารอื่นพิมพ์ชื่อเองได้ แต่ไม่มีโลโก้</p>
      <datalist id="known-banks">{knownBanks.map(({ key, name }) => <option key={key} value={name} />)}</datalist>
      {accounts.map((account, index) => <fieldset key={index} aria-label={`บัญชีที่ ${index + 1}`} className="m-0 grid min-w-0 gap-3 border-0 border-b p-0 pb-4">
        <div className="flex items-center justify-between gap-3"><strong className="font-medium">บัญชีที่ {index + 1}</strong>
          <RemoveButton label={`ลบบัญชีที่ ${index + 1}`} onClick={() => reshape(accounts.filter((_, position) => position !== index), Math.max(0, index - 1))} /></div>
        {accountFields.map(field => <Field key={field}><FieldLabel htmlFor={`account-${index}-${field}`}>{labels[field]}</FieldLabel>
          <Input id={`account-${index}-${field}`} data-bank={field === "bank" || undefined} list={field === "bank" ? "known-banks" : undefined} required maxLength={accountLimits[field]} value={account[field]} autoComplete="off"
            onChange={event => setAccounts(accounts.map((kept, position) => position === index ? { ...kept, [field]: event.target.value } : kept))} /></Field>)}
      </fieldset>)}
      {accounts.length < maxAccounts ? <Button data-add type="button" variant="outline" size="auto" className="justify-self-start" onClick={() => reshape([...accounts, blank], accounts.length)}><Plus aria-hidden="true" />เพิ่มบัญชี</Button>
        : <p className="m-0 text-sm text-muted-foreground">ใส่ได้ไม่เกิน {maxAccounts} บัญชี</p>}
      <Field><FieldLabel htmlFor="payment-contact">ติดต่อเรื่องการชำระเงิน</FieldLabel>
        <Input id="payment-contact" name="payment_contact" maxLength={paymentContactMax} placeholder="ชื่อและเบอร์โทร" defaultValue={issuer.payment_contact} /></Field>
    </div>
  </ActionForm>;
}
