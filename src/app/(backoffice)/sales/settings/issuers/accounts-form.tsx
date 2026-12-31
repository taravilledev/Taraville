"use client";

import { useState } from "react";
import { ActionForm } from "@/app/(backoffice)/walkin/action-form";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { accountLimits, bankKey, knownBanks, paymentContactMax, type PaymentAccount } from "@/lib/sales/billing-note";
import { saveIssuer } from "../../money-actions";
import type { Brand, Issuer } from "./issuer-data";
import { PreservedFields } from "./preserved-fields";

const fields = [["account_name", "ชื่อบัญชี"], ["account_number", "เลขที่บัญชี"]] as const;

/** The accounts customers pay a billing note into: one for each bank the company uses, and no other. It re-posts the company's own facts untouched. */
export function AccountsForm({ brand, issuer, requestId, caseId }: { brand: Brand; issuer: Issuer; requestId: string; caseId?: string }) {
  const [accounts, setAccounts] = useState<PaymentAccount[]>(() => knownBanks.map(({ key, name }) =>
    ({ account_name: "", account_number: "", ...issuer.payment_accounts.find(({ bank }) => bankKey(bank) === key), bank: name })));
  const isUsed = (account: PaymentAccount) => !!(account.account_name.trim() || account.account_number.trim());
  return <ActionForm action={saveIssuer.bind(null, { brand, version: issuer.version, requestId, caseId })} label="บันทึกบัญชีรับเงิน">
    <PreservedFields issuer={issuer} />
    <input type="hidden" name="payment_accounts" value={JSON.stringify(accounts.filter(isUsed))} />
    <div className="grid gap-4">
      <p className="m-0 text-sm text-muted-foreground">ใบวางบิลใช้ 4 ธนาคารนี้เท่านั้น ธนาคารที่ไม่ใช้ให้เว้นว่างทั้งสองช่อง ใบใหม่จะไม่พิมพ์ธนาคารนั้น</p>
      {accounts.map((account, index) => <fieldset key={account.bank} data-item-of="bank" tabIndex={-1} className="m-0 grid min-w-0 gap-3 border-0 border-b p-0 pb-4 outline-none">
        <legend className="mb-3 p-0 font-medium">{account.bank}</legend>
        {fields.map(([field, label]) => <Field key={field}><FieldLabel htmlFor={`account-${index}-${field}`}>{label}</FieldLabel>
          <Input id={`account-${index}-${field}`} data-item-of={field} required={isUsed(account)} maxLength={accountLimits[field]} value={account[field]} autoComplete="off"
            onChange={event => setAccounts(accounts.map((kept, position) => position === index ? { ...kept, [field]: event.target.value } : kept))} /></Field>)}
      </fieldset>)}
      <Field><FieldLabel htmlFor="payment-contact">ติดต่อเรื่องการชำระเงิน</FieldLabel>
        <Input id="payment-contact" name="payment_contact" maxLength={paymentContactMax} placeholder="ชื่อและเบอร์โทร" defaultValue={issuer.payment_contact} />
        <FieldDescription>ระบบใส่ให้ก่อนบนใบวางบิลใบใหม่ แก้ทีละใบได้ตอนออกใบ</FieldDescription></Field>
    </div>
  </ActionForm>;
}
