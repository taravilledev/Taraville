"use client";

import { useEffect, useRef, useTransition, type ChangeEvent, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { cn } from "@/lib/utils";

/** Every change rewrites the URL so the server list re-renders in place. `keep` carries the filters this form does not show. */
export function CostFilterForm({ path, keep, label, className, children }: {
  path: string; keep: Record<string, string | undefined>; label: string; className?: string; children: ReactNode;
}) {
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [isPending, startTransition] = useTransition();
  useEffect(() => () => clearTimeout(timer.current), []);

  function apply() {
    if (!form.current) return;
    const next = new URLSearchParams();
    for (const [key, value] of new FormData(form.current)) if (typeof value === "string" && value.trim()) next.set(key, value.trim());
    startTransition(() => router.replace(next.size ? `${path}?${next}` : path, { scroll: false }));
  }
  function onChange(event: ChangeEvent<HTMLFormElement>) {
    clearTimeout(timer.current);
    if (event.target.name === "q") timer.current = setTimeout(apply, 300);
    else apply();
  }
  function onSubmit(event: FormEvent) {
    event.preventDefault();
    clearTimeout(timer.current);
    apply();
  }

  return <form ref={form} role="search" aria-label={label} aria-busy={isPending} action={path} method="get" onChange={onChange} onSubmit={onSubmit}
    className={cn("transition-opacity", isPending && "opacity-60", className)}>
    {Object.entries(keep).map(([key, value]) => value && <input key={key} type="hidden" name={key} value={value} />)}
    {children}
  </form>;
}
