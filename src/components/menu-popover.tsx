"use client";

import { useRef, useState, type ComponentProps, type ReactElement, type ReactNode } from "react";
import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

/** A small list that opens beside its button and closes when one of its links or buttons is pressed. */
export function MenuPopover({ label, trigger, children, className, ...place }: { label: string; trigger: ReactElement; children: ReactNode; className: string }
  & Pick<ComponentProps<typeof PopoverContent>, "side" | "align">) {
  const [isOpen, setIsOpen] = useState(false);
  return <Popover open={isOpen} onOpenChange={setIsOpen}>
    <PopoverTrigger asChild>{trigger}</PopoverTrigger>
    <PopoverContent aria-label={label} className={`flex flex-col p-1.5 ${className}`} {...place}
      // The library skips links when it picks the first focus, which would land on the red button at the end of a menu.
      onOpenAutoFocus={event => { event.preventDefault(); const list = event.currentTarget as HTMLElement; (list.querySelector<HTMLElement>("a, button") ?? list).focus(); }}
      onClick={event => { if (event.target instanceof Element && event.target.closest("a, button")) setIsOpen(false); }}>{children}</PopoverContent>
  </Popover>;
}

/** `opens` is the id of the hidden opener of a dialog kept beside the menu; with neither `href` nor `opens` the item only says why it cannot be done. */
export type MenuItem = { label: string; note?: string; isDanger?: boolean; href?: string; opens?: string };
const itemClass = "flex min-h-(--tap-min) w-full cursor-pointer flex-col items-start justify-center rounded-sm border-0 bg-transparent px-3 py-1.5 text-left text-sm text-foreground no-underline hover:bg-muted";

/** The rare actions of a page, in one list at its header. */
export function HeaderMenu({ label, items }: { label: string; items: MenuItem[] }) {
  const trigger = useRef<HTMLButtonElement>(null);
  // Focus goes back to the menu button first, so closing the dialog lands there and not on a list item that is gone.
  const open = (id: string) => { trigger.current?.focus(); document.getElementById(id)?.click(); };
  if (!items.length) return null;
  return <MenuPopover label={label} align="end" className="w-62" trigger={<Button ref={trigger} variant="outline">{label}<ChevronDown aria-hidden="true" /></Button>}>
    {items.map(({ label: name, note, isDanger, href, opens }) => {
      const content = <><span className={cn(isDanger && "text-destructive")}>{name}</span>{note && <span className="text-xs text-muted-foreground">{note}</span>}</>;
      if (href) return <Link key={name} href={href} prefetch={false} className={itemClass}>{content}</Link>;
      if (opens) return <button key={name} type="button" className={itemClass} onClick={() => open(opens)}>{content}</button>;
      return <p key={name} className="m-0 flex flex-col px-3 py-1.5 text-sm text-muted-foreground">{content}</p>;
    })}
  </MenuPopover>;
}
