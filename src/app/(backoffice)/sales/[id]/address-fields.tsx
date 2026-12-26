"use client";

import { useState } from "react";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { addressPartKeys, addressPartLabels } from "@/lib/sales/models";
import { oneLineAddress } from "@/lib/sales/one-line-address";

type Parts = Record<(typeof addressPartKeys)[number], string>;

/** ADR 0088: the split address prints on the contracts, the one-line address on the other papers. The line follows the parts until it is typed by hand, so an address is typed once (ADR 0096). */
export function AddressFields({ id, parts: saved, address, only }: { id: string; parts?: Partial<Parts>; address?: string; only?: readonly string[] }) {
  const hidden = (name: string) => !!only && !only.includes(name);
  const [parts, setParts] = useState<Parts>(() => Object.fromEntries(addressPartKeys.map(key => [key, saved?.[key] ?? ""])) as Parts);
  // A form that does not show the address sends it back as it was.
  const [line, setLine] = useState(address || (hidden("address") ? "" : oneLineAddress(parts)));
  function type(key: keyof Parts, value: string) {
    const next = { ...parts, [key]: value };
    if (!line.trim() || line === oneLineAddress(parts)) setLine(oneLineAddress(next));
    setParts(next);
  }
  return <>
    {addressPartKeys.map(key => <Field key={key} hidden={hidden(`address_${key}`)}><FieldLabel htmlFor={`${id}-address_${key}`}>{addressPartLabels[key]}</FieldLabel>
      <Input id={`${id}-address_${key}`} name={`address_${key}`} maxLength={200} value={parts[key]} onChange={event => type(key, event.target.value)} /></Field>)}
    <Field className="col-span-full" hidden={hidden("address")}><FieldLabel htmlFor={`${id}-address`}>ที่อยู่ลูกค้า</FieldLabel>
      <Textarea id={`${id}-address`} className="min-h-[100px]" name="address" maxLength={2000} value={line} onChange={event => setLine(event.target.value)} /></Field>
  </>;
}
