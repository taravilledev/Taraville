"use client";

import { useId, useLayoutEffect, useRef, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { nativeDialogClass } from "@/components/native-dialog-styles";
import { wideDialogClass } from "@/components/drawer";
import { CloseButton } from "@/components/ui/icon-button";
import { cn } from "@/lib/utils";

/** A dialog that is a route: open while its URL is active, and closing it goes back to the list as it was. It looks like `Drawer isWide`; `dense` because this slot renders outside the app shell. */
export function RouteDialog({ title, children }: { title: ReactNode; children: ReactNode }) {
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
  return <dialog ref={dialog} aria-labelledby={titleId} className={cn("dense", nativeDialogClass, wideDialogClass)}
    onCancel={event => { if (event.target !== event.currentTarget) return; event.preventDefault(); router.back(); }}
    onClick={event => { if (event.target === event.currentTarget) router.back(); }}>
    <div className="sticky top-0 z-10 flex items-center justify-between gap-4 border-b bg-card px-5 py-3"><h2 id={titleId} className="m-0 text-md font-bold">{title}</h2>
      <CloseButton onClick={() => router.back()} /></div>
    <div className="flex flex-col gap-4 p-5">{children}</div>
  </dialog>;
}
