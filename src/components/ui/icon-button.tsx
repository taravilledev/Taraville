import * as React from "react"
import Link from "next/link"
import { ChevronLeft, ChevronRight, Search, Trash2, XIcon } from "lucide-react"

import { Button } from "@/components/ui/button"

/** A button that shows only an icon: `label` is its accessible name and hover hint (design-system §8 Icons). */
export function IconButton({ label, ...props }: Omit<React.ComponentProps<typeof Button>, "aria-label" | "title" | "size" | "asChild"> & { label: string }) {
  return <Button type="button" variant="ghost" size="icon" aria-label={label} title={label} {...props} />
}

/** The X in a dialog header. */
export function CloseButton(props: Omit<React.ComponentProps<typeof IconButton>, "label" | "children">) {
  return <IconButton label="ปิด" {...props}><XIcon aria-hidden="true" /></IconButton>
}

/** Removes one row or file from a form; `label` says which one. */
export function RemoveButton(props: Omit<React.ComponentProps<typeof IconButton>, "children">) {
  return <IconButton {...props}><Trash2 aria-hidden="true" /></IconButton>
}

/** Submits a form whose only control is its search box. A form with more filters says "ค้นหา" in words too. */
export function SearchButton() {
  return <IconButton type="submit" variant="outline" label="ค้นหา"><Search aria-hidden="true" /></IconButton>
}

/** Previous / next page of a list. */
export function PageStep({ to, href }: { to: "prev" | "next"; href: string }) {
  const label = to === "prev" ? "หน้าก่อนหน้า" : "หน้าถัดไป"
  const Icon = to === "prev" ? ChevronLeft : ChevronRight
  return <Button asChild variant="outline" size="icon"><Link href={href} prefetch={false} aria-label={label} title={label}><Icon aria-hidden="true" /></Link></Button>
}
