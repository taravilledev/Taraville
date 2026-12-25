"use client";

import { createContext, useState, type ReactNode } from "react";

/** Told `true` when a form opens over the page, and `false` once it closed without saving or its save has reached the page. */
export const KeepTyped = createContext<(isKept: boolean) => void>(() => {});

/**
 * Starts a task page afresh when its project changed, so a saved form never keeps old input under cacheComponents.
 * A change saved in a form over the page is the exception: the page takes the new facts and keeps what is typed on it (ADR 0096).
 */
export function TaskBody({ version, className, children }: { version: string; className?: string; children: ReactNode }) {
  const [shown, setShown] = useState({ version, key: version });
  const [isKept, setIsKept] = useState(false);
  if (version !== shown.version) setShown({ version, key: isKept ? shown.key : version });
  return <KeepTyped.Provider value={setIsKept}><div className={className} key={shown.key}>{children}</div></KeepTyped.Provider>;
}
