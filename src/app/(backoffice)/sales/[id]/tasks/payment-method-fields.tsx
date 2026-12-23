"use client";

import { useId, useState } from "react";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";

/** Cash or loan; the mortgage amount belongs to a loan only. */
export function PaymentMethodFields({ initialMethod = "", initialMortgage }: { initialMethod?: string; initialMortgage?: string }) {
  const id = useId();
  const [method, setMethod] = useState(initialMethod);
  return <>
    <Field><FieldLabel htmlFor={`${id}-method`}>วิธีชำระ</FieldLabel><NativeSelect id={`${id}-method`} name="payment_method" required value={method} onChange={event => setMethod(event.target.value)}>
      <option value="" disabled>เลือกวิธีชำระ</option><option value="cash">เงินสด</option><option value="loan">กู้ธนาคาร</option>
    </NativeSelect></Field>
    {method === "loan" && <Field><FieldLabel htmlFor={`${id}-mortgage`}>ยอดยื่นกู้ (บาท)</FieldLabel><Input id={`${id}-mortgage`} name="mortgage" inputMode="decimal" defaultValue={initialMortgage} /></Field>}
  </>;
}
