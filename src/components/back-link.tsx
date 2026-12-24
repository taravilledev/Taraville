import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import { cn } from "@/lib/utils";
import { textActionClass } from "./action-link-styles";

/** The way back at the top of a page: an arrow and the name of the page it goes to. */
export function BackLink({ href, className, children }: { href: string; className?: string; children: ReactNode }) {
  return <Link className={cn(textActionClass, className)} href={href} prefetch={false}><ArrowLeft aria-hidden="true" />{children}</Link>;
}
