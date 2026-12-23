"use client";

import { useId, useLayoutEffect, useRef, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { nativeDialogBodyClass, nativeDialogClass, nativeDialogHeaderClass } from "@/components/native-dialog-styles";
import { Button } from "@/components/ui/button";

/** A dialog that is a route: open while its URL is active, and closing it goes back to the list as it was. */
export function RouteDialog({ title, children }: { title: string; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const router = useRouter();
  // A layout effect, because its cleanup runs while the dialog is still on the page: only then does close() give the focus back to the row.
  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    // The browser's Back button only hides this route; a dialog left open would keep the list behind it blocked.
    return () => element?.close();
  }, []);
  // Going back is what closes it, so there is no `onClose`: the cleanup above also fires that event.
  // The target check skips a dismissed file picker, whose own `cancel` event bubbles up to here.
  return <dialog ref={dialog} aria-labelledby={titleId} className={nativeDialogClass}
    onCancel={event => { if (event.target !== event.currentTarget) return; event.preventDefault(); router.back(); }}
    onClick={event => { if (event.target === event.currentTarget) router.back(); }}>
    <div className={nativeDialogHeaderClass}><h2 id={titleId}>{title}</h2>
      <Button variant="ghost" size="sm" onClick={() => router.back()}>ปิด</Button></div>
    <div className={nativeDialogBodyClass}>{children}</div>
  </dialog>;
}
