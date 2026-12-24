import * as React from "react"
import { XIcon } from "lucide-react"

import { Button } from "@/components/ui/button"

/** A button that shows only an icon: `label` is its accessible name and hover hint (design-system §8 Icons). */
export function IconButton({ label, ...props }: Omit<React.ComponentProps<typeof Button>, "aria-label" | "title" | "size" | "asChild"> & { label: string }) {
  return <Button type="button" variant="ghost" size="icon" aria-label={label} title={label} {...props} />
}

/** The X in a dialog header. */
export function CloseButton(props: Omit<React.ComponentProps<typeof IconButton>, "label" | "children">) {
  return <IconButton label="ปิด" {...props}><XIcon aria-hidden="true" /></IconButton>
}
