"use client";

import { Fragment, useEffect, useRef, useState, useTransition, type ChangeEvent, type FormEvent, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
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
  // `sent`: the addresses this form asked for and has not reached. After one of them the fields stay as they are, and keep the focus.
  // Any other address came from a link or the Back button: the fields start again from it, and once more when its content (`children`) arrives later.
  const query = useSearchParams().toString(), at = useRef({ query, sent: [] as string[], isOutside: false }), [round, setRound] = useState(0);
  useEffect(() => {
    const now = at.current;
    if (now.query !== query) {
      const own = now.sent.indexOf(query);
      at.current = { query, sent: own < 0 ? [] : now.sent.slice(own + 1), isOutside: own < 0 };
    }
    if (at.current.isOutside) setRound(value => value + 1);
  }, [query, children]);

  function apply() {
    if (!form.current) return;
    const next = new URLSearchParams();
    for (const [key, value] of new FormData(form.current)) if (typeof value === "string" && value.trim()) next.set(key, value.trim());
    at.current.sent.push(next.toString());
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
    <Fragment key={round}>{children}</Fragment>
  </form>;
}
