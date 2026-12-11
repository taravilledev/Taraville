"use client";

import type { ReactNode } from "react";

// Closes on a tap on one of its links; a same-page link would otherwise leave the panel over its target.
export function MobileMenu({ children }: { children: ReactNode }) {
  return (
    <details className="mobile-menu" onClick={event => { if ((event.target as Element).closest("a")) event.currentTarget.open = false; }}>
      <summary>เมนู <span aria-hidden="true">☰</span></summary>
      {children}
    </details>
  );
}
