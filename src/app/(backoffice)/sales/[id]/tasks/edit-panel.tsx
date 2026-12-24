"use client";

import { createContext, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { SavedInPlace } from "@/app/(backoffice)/walkin/action-form";
import { drawerClass } from "@/components/drawer";
import { nativeDialogClass } from "@/components/native-dialog-styles";
import { noticeClass } from "@/components/notice";
import { Button } from "@/components/ui/button";
import { CloseButton } from "@/components/ui/icon-button";
import { cn } from "@/lib/utils";

/** The value that was clicked: the field's name, and its position when the field is a list. */
export type PanelTarget = { name: string; item?: number };
export const PanelItem = createContext(0);
const snapshot = (node: HTMLElement) => JSON.stringify([...node.querySelectorAll("form")].map(form => [...new FormData(form).entries()]));

/** A saved record's own form, opened over a page at the value that was clicked. Mount it only while it is open. */
export function EditPanel({ title, note, target, children, onClose, onSaved }: {
  title: string; note: string; target: PanelTarget; children: ReactNode; onClose: () => void; onSaved: (saved: string) => void;
}) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const baseline = useRef("");
  const [isWarning, setIsWarning] = useState(false);
  useEffect(() => {
    const node = dialog.current;
    if (!node) return;
    if (!node.open) node.showModal();
    baseline.current = snapshot(node);
    const field = node.querySelectorAll<HTMLElement>(`[data-item-of="${target.name}"]`)[target.item ?? 0] ?? node.querySelector<HTMLElement>(`form [name="${target.name}"]:not([type=hidden])`);
    field?.scrollIntoView({ block: "center" });
    field?.focus({ preventScroll: true });
    if (field instanceof HTMLInputElement) field.select();
  }, [target]);
  const close = () => dialog.current?.close(); // the browser returns focus to the clicked value
  const leave = () => dialog.current && snapshot(dialog.current) !== baseline.current ? setIsWarning(true) : close();
  return <dialog ref={dialog} aria-labelledby={`${id}-title`} aria-describedby={`${id}-note`} className={cn(nativeDialogClass, drawerClass)} onClose={onClose}
    onCancel={event => { event.preventDefault(); leave(); }} onKeyDown={event => { if (event.key === "Escape") { event.preventDefault(); leave(); } }}
    onClick={event => { if (event.target === event.currentTarget) leave(); }}>
    <div className="sticky top-0 z-10 grid gap-2 border-b bg-card px-5 py-3">
      <div className="flex items-center justify-between gap-4"><h2 id={`${id}-title`} className="m-0 text-md font-bold">{title}</h2>
        <CloseButton onClick={leave} /></div>
      {isWarning && <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-warn-tint px-3 py-2 text-warn-ink">
        ยังไม่ได้บันทึกค่าที่แก้ <Button type="button" variant="outline" size="sm" onClick={close}>ปิดโดยไม่แก้</Button></div>}
    </div>
    <div className="flex flex-col gap-4 p-5">
      <p id={`${id}-note`} className={cn(noticeClass, "m-0")}>{note}</p>
      <SavedInPlace.Provider value={saved => { onSaved(saved); close(); }}><PanelItem.Provider value={target.item ?? 0}>{children}</PanelItem.Provider></SavedInPlace.Provider>
    </div>
  </dialog>;
}
