"use client";

import { destructiveActionClass, primaryActionClass, secondaryActionClass } from "@/components/action-link-styles";
import { formErrorClass } from "@/components/form-feedback";
import type { Fix } from "@/lib/errors/error-map";
import { requiredMessage } from "./required-message";
import { Loader2 } from "lucide-react";
import { useActionState, useEffect, useRef, type ReactNode } from "react";

const actionFooterClass = "mt-4 flex items-center justify-between gap-6 pt-2 pb-3 max-[640px]:flex-col max-[640px]:items-stretch";
const stickyActionFooterClass =
  "sticky bottom-0 z-[5] -mx-3 border-t bg-background px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] " +
  "max-[640px]:-mx-2 max-[640px]:px-2 [&>button[type=submit]]:w-full";

export type ActionState = { error: string; field?: string; fix?: Fix };
export function ActionForm({ action, children, label = "บันทึกข้อมูล", pendingLabel, id, sticky = false, inline = false, destructive = false, secondaryAction, next, onFieldError }: {
  action: (state: ActionState, data: FormData) => Promise<ActionState>;
  children: ReactNode; label?: string; pendingLabel?: string; id?: string; sticky?: boolean; inline?: boolean; destructive?: boolean;
  secondaryAction?: { label: string; onClick: () => void } | { label: string; href: string };
  // A multi-step form: while `next` is set it replaces the submit button; onFieldError lets the form reveal the step holding the rejected field.
  next?: { label: string; onClick: () => void }; onFieldError?: (field: string) => void;
}) {
  const form = useRef<HTMLFormElement>(null);
  const [state, submit, isPending] = useActionState(async (previous: ActionState, data: FormData) => {
    const result = await action(previous, data);
    for (const element of Array.from(form.current?.elements ?? [])) {
      // A shown password (PasswordInput) is type="text", so autocomplete identifies it too.
      if (element instanceof HTMLInputElement && (element.type === "password" || element.autocomplete.endsWith("-password"))) {
        element.value = "";
        element.dispatchEvent(new Event("input", { bubbles: true }));
      }
    }
    return result;
  }, { error: "" });
  const error = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (!state.error || isPending) return;
    const field = state.field && form.current?.elements.namedItem(state.field);
    if (field instanceof HTMLElement && state.field && onFieldError) {
      onFieldError(state.field);
      requestAnimationFrame(() => field.focus()); // after the revealed step has rendered
    } else if (field instanceof HTMLElement) {
      field.focus();
    } else {
      error.current?.focus();
    }
  }, [state, isPending, onFieldError]);
  // #108: Thai text for a missing required field. `invalid` does not bubble, so listen in the capture phase;
  // clear only the message set here (the field may carry another component's own custom message).
  useEffect(() => {
    const node = form.current;
    if (!node) return;
    const onInvalid = (event: Event) => {
      const field = event.target as HTMLInputElement;
      const message = requiredMessage(field);
      if (!message) return;
      field.setCustomValidity(message);
      field.dataset.requiredMessage = message;
    };
    const onEdit = (event: Event) => {
      const field = event.target as HTMLInputElement;
      if (!field.dataset?.requiredMessage) return;
      if (field.validationMessage === field.dataset.requiredMessage) field.setCustomValidity("");
      delete field.dataset.requiredMessage;
    };
    node.addEventListener("invalid", onInvalid, true);
    node.addEventListener("input", onEdit, true);
    node.addEventListener("change", onEdit, true);
    return () => {
      node.removeEventListener("invalid", onInvalid, true);
      node.removeEventListener("input", onEdit, true);
      node.removeEventListener("change", onEdit, true);
    };
  }, []);
  // Successful actions redirect; a rejected save must not reset the entered data.
  return <form id={id} action={submit} ref={form} className={inline ? "inline-flex flex-col items-start" : undefined} onReset={event => event.preventDefault()}>
    <fieldset className="m-0 min-w-0 border-0 p-0" disabled={isPending}>{children}</fieldset>
    {state.error && <p ref={error} className={formErrorClass} role="alert" tabIndex={-1}>{state.error}</p>}
    {state.error && state.fix && <a className={`${secondaryActionClass} mt-2`} href={state.fix.href}>{state.fix.label}</a>}
    <div className={inline ? undefined : sticky ? `mt-4 flex items-center justify-between gap-6 max-[640px]:flex-col max-[640px]:items-stretch ${stickyActionFooterClass}` : actionFooterClass}>
      {secondaryAction && ("href" in secondaryAction
        ? <a className={secondaryActionClass} href={isPending ? undefined : secondaryAction.href} aria-disabled={isPending || undefined}>{secondaryAction.label}</a>
        : <button type="button" className={secondaryActionClass} disabled={isPending} onClick={secondaryAction.onClick}>{secondaryAction.label}</button>)}
      {next ? <button type="button" className={`${primaryActionClass} min-[641px]:ml-auto`} onClick={next.onClick}>{next.label}</button>
      : <button className={inline ? secondaryActionClass : destructive ? destructiveActionClass : primaryActionClass} disabled={isPending} type="submit">
      {isPending && pendingLabel && <Loader2 className="mr-2 animate-spin" size={18} aria-hidden />}
      {isPending ? pendingLabel ?? "กำลังดำเนินการ…" : label}
    </button>}</div>
  </form>;
}
