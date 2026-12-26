"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { movedCards } from "@/lib/sales/case-navigation";

/** A link kept from before each Taraville stage had its own tab names a card of the old shared tab; the server never sees that part of the address. */
export function MovedCard({ caseId }: { caseId: string }) {
  const router = useRouter();
  useEffect(() => {
    const tab = movedCards[window.location.hash.slice(1)];
    if (tab) router.replace(`/sales/${caseId}?tab=${tab}`);
  }, [router, caseId]);
  return null;
}
