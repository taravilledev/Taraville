"use client";

import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { holdBack, leaveQuestion, snapshot } from "@/app/(backoffice)/walkin/unsaved-changes-guard";
import { useConfirm } from "@/components/confirm-dialog";

/** A form in a drawer: closing it with something typed asks first, and what is thrown away is gone when it opens again. */
export function DrawerForm({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  // A new round is a new form: `ActionForm` ignores reset, so that a rejected save keeps what was typed.
  const [round, setRound] = useState(0);
  const { confirm, confirmDialog } = useConfirm();
  useEffect(() => {
    const dialog = box.current?.closest("dialog"), form = box.current?.querySelector("form");
    if (!dialog || !form) return;
    const baseline = snapshot(form), isDirty = () => snapshot(form) !== baseline;
    const leave = (event: Event) => {
      const target = event.target;
      // The question is a dialog inside this one; its own Escape and buttons are not a way out of the drawer. Neither is a dismissed file picker, whose `cancel` bubbles up to here.
      if (!(target instanceof Element) || target.closest("dialog") !== dialog) return;
      if (event instanceof KeyboardEvent ? event.key !== "Escape" : target !== dialog && (event.type === "cancel" || !target.closest("[data-slot=dialog-close]"))) return;
      if (!isDirty()) return;
      event.preventDefault(); event.stopPropagation();
      void confirm(leaveQuestion).then(isConfirmed => { if (isConfirmed) { setRound(value => value + 1); dialog.close(); } });
    };
    const beforeUnload = (event: BeforeUnloadEvent) => { if (isDirty()) { event.preventDefault(); event.returnValue = ""; } };
    for (const type of ["click", "keydown", "cancel"]) dialog.addEventListener(type, leave, true);
    window.addEventListener("beforeunload", beforeUnload);
    // Going back closes the drawer or leaves the page by itself; closing it here too would write its address over the one gone back to.
    const release = holdBack(isDirty, () => confirm(leaveQuestion).then(isConfirmed => { if (isConfirmed) setRound(value => value + 1); return isConfirmed; }));
    return () => { release(); for (const type of ["click", "keydown", "cancel"]) dialog.removeEventListener(type, leave, true); window.removeEventListener("beforeunload", beforeUnload); };
  }, [round, confirm]);
  return <div ref={box} className="contents"><Fragment key={round}>{children}</Fragment>{confirmDialog}</div>;
}
