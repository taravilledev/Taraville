"use client"

import { useEffect, useRef, type ReactElement, type ReactNode, type SyntheticEvent } from "react"
import { useRouter, useSearchParams } from "next/navigation"

import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog"
import { cn } from "@/lib/utils"

// Side drawer from 768px, bottom sheet below. The body scrolls under a sticky header; `footer` sticks to the bottom.
export const drawerClass =
  // max-w-none: the browser's own dialog max-width would otherwise leave a gap beside the bottom sheet.
  "m-0 ml-auto h-dvh max-h-dvh w-[min(28rem,100vw)] max-w-none rounded-none border-0 border-l open:flex open:flex-col [&>div:last-child]:flex-1 " +
  "max-md:mt-auto max-md:h-auto max-md:max-h-[85dvh] max-md:w-full max-md:rounded-t-lg max-md:border-l-0 max-md:border-t"

/** A long form or record that should be seen whole: a centred dialog with room for columns from 768px, the same bottom sheet below. */
export const wideDialogClass = cn(drawerClass, "md:m-auto md:h-fit md:max-h-[calc(100dvh-1rem)] md:w-[min(80rem,calc(100vw-2rem))] md:rounded-lg md:border")

/** `?drawer=<name>` opens it on load; closing drops the param so a reload does not reopen it. `isCentred` keeps the same behaviour in a centred dialog; `isWide` centres a long form in an 80rem dialog from 768px, so it can use columns. */
export function Drawer({ name, title, trigger, footer, children, isCentred, isWide }: {
  name: string; title: string; trigger: ReactElement; footer?: ReactNode; children: ReactNode; isCentred?: boolean; isWide?: boolean;
}) {
  const opener = useRef<HTMLButtonElement>(null)
  const router = useRouter()
  const query = useSearchParams().toString()
  const lastQuery = useRef(query)
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("drawer") === name) opener.current?.click()
  }, [name])
  // The page stays and its params change: a link that asks for this drawer opens it, and a saved form's redirect closes it.
  useEffect(() => {
    if (lastQuery.current === query) return
    lastQuery.current = query
    const dialog = document.getElementById(opener.current?.getAttribute("aria-controls") ?? "")
    if (!(dialog instanceof HTMLDialogElement)) return
    if (new URLSearchParams(query).get("drawer") !== name) dialog.close()
    else if (!dialog.open) opener.current?.click()
  }, [query, name])
  const dropParam = (event: SyntheticEvent) => {
    // React passes on the close of a dialog inside this one, for example a confirm; that must not close the drawer.
    if (event.target !== event.currentTarget) return
    // The event comes after the closing: by then the drawer can be open again.
    if (event.currentTarget instanceof HTMLDialogElement && event.currentTarget.open) return
    const url = new URL(window.location.href)
    if (url.searchParams.get("drawer") !== name) return
    url.searchParams.delete("drawer")
    // Through the router: with history.replaceState it keeps the old params, and the next action in a dialog route loads the whole page.
    router.replace(`${url.pathname}${url.search}${url.hash}`, { scroll: false })
  }
  return (
    <Dialog>
      <DialogTrigger asChild ref={opener}>{trigger}</DialogTrigger>
      <DialogContent title={title} className={isCentred ? undefined : isWide ? wideDialogClass : drawerClass} onClose={dropParam}>
        {children}
        {footer && <div className="sticky bottom-0 z-10 mt-auto -mx-5 -mb-5 flex justify-end gap-2 border-t bg-card px-5 py-3">{footer}</div>}
      </DialogContent>
    </Dialog>
  )
}
