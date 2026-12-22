import type { ReactNode } from "react";
import Link from "next/link";
import { ChevronRight, FileText, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/** The row link of design-system §8: opens a document or another page. For an action use <Button>; inside a sentence a plain <Link>. */
export function OpenLink({ href, title, detail, icon: Icon = FileText, className }: {
  href: string; title: ReactNode; detail?: ReactNode; icon?: LucideIcon; className?: string;
}) {
  return <Link className={cn("flex min-h-(--tap-min) items-center gap-3 rounded-lg border bg-card p-3 text-foreground no-underline hover:border-primary hover:bg-primary-tint " +
    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary", className)} href={href} prefetch={false}>
    <span className="grid size-10 flex-none place-items-center rounded-lg bg-primary-tint text-primary"><Icon className="size-5" aria-hidden="true" /></span>
    <span className="grid min-w-0 flex-1"><span className="font-semibold">{title}</span>
      {detail && <span className="flex flex-wrap gap-x-3 text-sm text-muted-foreground [&>span]:whitespace-nowrap">{detail}</span>}</span>
    <ChevronRight className="size-5 flex-none text-muted-foreground" aria-hidden="true" />
  </Link>;
}
