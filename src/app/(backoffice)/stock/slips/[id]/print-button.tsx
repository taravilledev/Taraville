"use client";

import { Printer } from "lucide-react";
import { secondaryActionClass } from "@/components/action-link-styles";

export function PrintButton() {
  return <button type="button" className={`${secondaryActionClass} inline-flex items-center gap-2`} onClick={() => window.print()}><Printer size={16} aria-hidden="true" />พิมพ์ใบเบิก</button>;
}
