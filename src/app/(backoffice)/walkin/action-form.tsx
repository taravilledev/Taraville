"use client";

import { destructiveActionClass, primaryActionClass, secondaryActionClass } from "@/components/action-link-styles";
import { formErrorClass } from "@/components/form-feedback";
import type { Fix } from "@/lib/errors/error-map";
import { validityMessage } from "./required-message";
import { ArrowLeft, Loader2 } from "lucide-react";
import { createContext, useActionState, useContext, useEffect, useRef, type FormEvent, type ReactNode } from "react";
import { useConfirm } from "@/components/confirm-dialog";

const actionFooterClass = "mt-4 flex items-center justify-between gap-6 pt-2 pb-3 max-[640px]:flex-col max-[640px]:items-stretch";
const stickyActionFooterClass =
  "sticky bottom-(--bar-h) z-[5] -mx-3 border-t bg-background px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] " +
  "max-[640px]:-mx-2 max-[640px]:px-2 [&>button[type=submit]]:w-full";

/** `saved` is the name of the call that succeeded; only a form that stays on its page gets one, the others redirect. */
export type ActionState = { error: string; field?: string; fix?: Fix; saved?: string };
/** Set around forms that open over a page: a save then stays there and calls this, instead of redirecting to the form's own destination. */
export const SavedInPlace = createContext<((saved: string) => void) | null>(null);
// Asks before saving when the named checkbox started checked and is now unchecked (e.g. switching a record inactive).
type ConfirmText = { title: string; description: string; confirmLabel: string };
export type UncheckConfirm = ConfirmText & { name: string };
// Spaces fields stacked straight in the form. :where() adds no specificity, so a margin set on the child wins.
const fieldsClass = "m-0 min-w-0 border-0 p-0 [:where(&>:not([type=hidden])+:is([data-slot=field],[data-slot=evidence],.grid))]:mt-4";

export function ActionForm({ action, children, label = "บันทึกข้อมูล", pendingLabel, id, sticky = false, inline = false, destructive = false, secondaryAction, next, onFieldError, confirmUncheck, confirmSubmit }: {
  action: (state: ActionState, data: FormData) => Promise<ActionState>;
  children: ReactNode; label?: string; pendingLabel?: string; id?: string; sticky?: boolean; inline?: boolean; destructive?: boolean;
  secondaryAction?: { label: string; onClick: () => void } | { label: string; href: string };
  // A multi-step form: while `next` is set it replaces the submit button; onFieldError lets the form reveal the step holding the rejected field.
  next?: { label: string; onClick: () => void }; onFieldError?: (field: string) => void; confirmUncheck?: UncheckConfirm;
  confirmSubmit?: ConfirmText; // asks before every submit (e.g. a delete)
}) {
  const form = useRef<HTMLFormElement>(null);
  const { confirm, confirmDialog } = useConfirm();
  const onSaved = useContext(SavedInPlace);
  const [state, submit, isPending] = useActionState(async (previous: ActionState, data: FormData) => {
    const result = await action(previous, data);
    for (const element of Array.from(form.current?.elements ?? [])) {
      // A shown password (PasswordInput) is type="text", so autocomplete identifies it too.
      if (element instanceof HTMLInputElement && (element.type === "password" || element.autocomplete.endsWith("-password"))) {
        element.value = "";
        element.dispatchEvent(new Event("input", { bubbles: true }));
      }
    }
    if (result.saved) onSaved?.(result.saved);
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
  // #108: Thai text for a field the browser rejects. `invalid` does not bubble, so listen in the capture phase;
  // clear only the message set here (the field may carry another component's own custom message).
  useEffect(() => {
    const node = form.current;
    if (!node) return;
    const onInvalid = (event: Event) => {
      const field = event.target as HTMLInputElement;
      const message = validityMessage(field);
      if (!message) return;
      field.setCustomValidity(message);
      field.dataset.validityMessage = message;
    };
    const onEdit = (event: Event) => {
      const field = event.target as HTMLInputElement;
      if (!field.dataset?.validityMessage) return;
      if (field.validationMessage === field.dataset.validityMessage) field.setCustomValidity("");
      delete field.dataset.validityMessage;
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
  // Ask in the submit event, not inside the action: an action runs as a transition, so the dialog's text would not render before it opens.
  const isConfirmed = useRef(false);
  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    const box = confirmUncheck && event.currentTarget.elements.namedItem(confirmUncheck.name);
    const question = confirmSubmit ?? (box instanceof HTMLInputElement && box.defaultChecked && !box.checked ? confirmUncheck : undefined);
    if (!question || isConfirmed.current) {
      isConfirmed.current = false;
      return;
    }
    event.preventDefault();
    if (await confirm({ ...question, cancelLabel: "ยกเลิก" })) {
      isConfirmed.current = true;
      form.current?.requestSubmit();
    }
  }
  const backArrow = secondaryAction && /^(ย้อน)?กลับ/.test(secondaryAction.label) && <ArrowLeft aria-hidden="true" />;
  return <form id={id} action={submit} onSubmit={confirmUncheck || confirmSubmit ? onSubmit : undefined} ref={form} className={inline ? "inline-flex flex-col items-start" : undefined} onReset={event => event.preventDefault()}>
    <fieldset className={fieldsClass} disabled={isPending}>{onSaved && <input type="hidden" name="stay" value="on" />}{children}</fieldset>
    {state.error && <p ref={error} className={formErrorClass} role="alert" tabIndex={-1}>{state.error}</p>}
    {state.error && state.fix && <a className={`${secondaryActionClass} mt-2`} href={state.fix.href}>{state.fix.label}</a>}
    <div className={inline ? undefined : sticky ? `mt-4 flex items-center justify-between gap-6 max-[640px]:flex-col max-[640px]:items-stretch ${stickyActionFooterClass}` : actionFooterClass}>
      {secondaryAction && ("href" in secondaryAction
        ? <a className={secondaryActionClass} href={isPending ? undefined : secondaryAction.href} aria-disabled={isPending || undefined}>{backArrow}{secondaryAction.label}</a>
        : <button type="button" className={secondaryActionClass} disabled={isPending} onClick={secondaryAction.onClick}>{backArrow}{secondaryAction.label}</button>)}
      {next ? <button type="button" className={`${primaryActionClass} min-[641px]:ml-auto`} onClick={next.onClick}>{next.label}</button>
      : <button className={inline ? secondaryActionClass : destructive ? destructiveActionClass : primaryActionClass} disabled={isPending} type="submit">
      {isPending && pendingLabel && <Loader2 className="animate-spin" aria-hidden />}
      {isPending ? pendingLabel ?? "กำลังดำเนินการ…" : label}
    </button>}</div>
    {(confirmUncheck || confirmSubmit) && confirmDialog}
  </form>;
}
