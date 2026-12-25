"use client";

import { useState, type ChangeEvent, type ComponentProps } from "react";
import type { Stop } from "./paper-form";

export function Tick({ children, ...props }: Omit<ComponentProps<"input">, "type">) {
  return <label className="flex min-h-(--tap-min) items-start gap-2 py-1"><input type="checkbox" className="mt-1 size-4 shrink-0 accent-primary" {...props} /><span>{children}</span></label>;
}
/** The tick that confirms a paper. It holds for what was `shown` when it was ticked: change anything and it has to be ticked again (ADR 0096). */
export function useSure(...shown: unknown[]) {
  const now = JSON.stringify(shown), [ticked, setTicked] = useState(""), isSure = ticked === now;
  const stop: Stop | null = isSure ? null : { why: "ติ๊กยืนยันก่อน", field: "confirmed", isTick: true };
  return { stop, tick: { name: "confirmed", checked: isSure, onChange: (event: ChangeEvent<HTMLInputElement>) => setTicked(event.target.checked ? now : "") } };
}
