import { collectionShares } from "@/lib/sales/collection-totals";
import { cn } from "@/lib/utils";

/** The mark colours of received money, money due and money that comes later, in that order. */
export const moneyTones = ["bg-success-ink", "bg-warn-ink", "bg-line-strong"] as const;

export function MoneyBar({ received, due, rest, className }: { received: bigint | null; due: bigint | null; rest: bigint | null; className: string }) {
  return <div aria-hidden="true" className={cn("flex gap-0.5 overflow-hidden rounded-full bg-secondary", className)}>
    {collectionShares(received, due, rest).map((share, index) => share > 0 && <span key={moneyTones[index]} className={moneyTones[index]} style={{ flex: `${share} 1 0` }} />)}
  </div>;
}
