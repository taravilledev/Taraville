"use client";

import { useEffect, useRef } from "react";
import { useConfirm } from "@/components/confirm-dialog";

export const leaveQuestion = { title: "ออกโดยไม่บันทึก?", description: "ข้อมูลที่แก้ไว้จะหาย และกู้คืนไม่ได้", cancelLabel: "อยู่ต่อ", confirmLabel: "ออกโดยไม่บันทึก" };
export const snapshot = (form: HTMLFormElement) => JSON.stringify(Array.from(new FormData(form).entries()));

type Traverse = Event & { navigationType: string; destination: { index: number } };
type Navigation = EventTarget & { currentEntry: { index: number } };
/**
 * The browser's own Back and Forward buttons, asked about like a link. Only a browser with the Navigation API lets a page hold them, and only after
 * the person has used the page; elsewhere they leave as before. Returns how to stop.
 */
export function holdBack(isDirty: () => boolean, ask: () => Promise<boolean>) {
  const { navigation } = window as { navigation?: Navigation };
  let isLeaving = false;
  const hold = (event: Event) => {
    const { navigationType, destination } = event as Traverse;
    if (!navigation || navigationType !== "traverse" || !event.cancelable) return;
    if (isLeaving) { isLeaving = false; return; }
    if (!isDirty()) return;
    const steps = destination.index - navigation.currentEntry.index;
    event.preventDefault();
    void ask().then(isConfirmed => { if (isConfirmed) { isLeaving = true; window.history.go(steps); } });
  };
  navigation?.addEventListener("navigate", hold);
  return () => navigation?.removeEventListener("navigate", hold);
}

// Dirty = the form's current values differ from the values it loaded with, so retyping the same text is not a change.
// A form that saves in place knows better than its first values, and passes `isDirty` itself.
export function UnsavedChangesGuard({ formId, isDirty: known }: { formId: string; isDirty?: boolean }) {
  const { confirm, confirmDialog } = useConfirm();
  const isLeaving = useRef(false);
  const latest = useRef(known);
  useEffect(() => { latest.current = known; }, [known]);

  useEffect(() => {
    const form = document.getElementById(formId);
    if (!(form instanceof HTMLFormElement)) return;
    const baseline = snapshot(form);
    const isDirty = () => latest.current ?? snapshot(form) !== baseline;
    const beforeUnload = (event: BeforeUnloadEvent) => { if (!isLeaving.current && isDirty()) { event.preventDefault(); event.returnValue = ""; } };
    const leave = (event: MouseEvent) => {
      const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
      if (link && !event.defaultPrevented && !event.ctrlKey && !event.metaKey && !event.shiftKey
        && link.getAttribute("target") !== "_blank" && !isLeaving.current && isDirty()) {
        event.preventDefault(); event.stopPropagation();
        void confirm(leaveQuestion)
          .then(isConfirmed => { if (isConfirmed) { isLeaving.current = true; link.click(); } });
      }
    };
    const release = holdBack(() => !isLeaving.current && isDirty(), () => confirm(leaveQuestion));
    window.addEventListener("beforeunload", beforeUnload);
    document.addEventListener("click", leave, true);
    return () => { release(); window.removeEventListener("beforeunload", beforeUnload); document.removeEventListener("click", leave, true); };
  }, [formId, confirm]);

  return confirmDialog;
}
