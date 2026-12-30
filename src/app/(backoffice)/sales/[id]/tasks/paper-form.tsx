"use client";

import { useActionState, useEffect, useId, useRef, useState, type ReactNode, type RefObject } from "react";
import type { ActionState } from "@/app/(backoffice)/walkin/action-form";
import { UnsavedChangesGuard } from "@/app/(backoffice)/walkin/unsaved-changes-guard";
import { Button } from "@/components/ui/button";
import { PaperFinish, PaperFrame, PaperHint, PaperSide, ValueSources, type ValueSource } from "./paper-frame";

/** Why the page cannot be sent yet, and the field or the word that settles it. A tick still to come is not a problem, so it is not amber. */
export type Stop = { why: string; field?: string; onGo?: () => void; isTick?: boolean };
type Props = {
  action: (state: ActionState, data: FormData) => Promise<ActionState>; label: string;
  /** What sending it will do, and what follows from it. */
  title: string; note: string; stop: Stop | null;
  paperRef?: RefObject<HTMLDivElement | null>; paper: ReactNode; side: ReactNode;
  /** Where the words on the paper come from. Without it nothing is typed on the paper: the fields are in `side`, beside it. */
  sources?: ValueSource[];
  /** Leaving with something typed always asks first. A form with fields the browser cannot see as changed says so itself. */
  isDirty?: boolean;
  /** A button that settles the error, above the main one. */
  remedy?: ReactNode;
  /** What the last error was about has changed since, so it is no longer shown. */
  isErrorOver?: boolean;
};

/** A page that is one paper with one button: typed on the paper, checked beside it, sent once (ADR 0096). Put the panels of `usePaperPanels` after it, not inside. */
export function PaperForm({ action, label, title, note, stop, paperRef, paper, side, sources, isDirty, remedy, isErrorOver }: Props) {
  const id = useId();
  const form = useRef<HTMLFormElement>(null);
  const [state, submit, isPending] = useActionState(action, { error: "" });
  // One page can offer two actions (a receipt's wording or its amount): an error stays with the button that was pressed.
  const [sent, setSent] = useState(label);
  function goTo(name: string) {
    const found = form.current?.elements.namedItem(name), field = found instanceof RadioNodeList ? found[0] : found;
    if (!(field instanceof HTMLElement)) return;
    field.scrollIntoView({ block: "center" });
    field.focus({ preventScroll: true });
  }
  useEffect(() => { if (state.field && !isPending) goTo(state.field); }, [state, isPending]);
  return <form ref={form} id={id} action={submit} onSubmit={() => setSent(label)} noValidate onReset={event => event.preventDefault()} className="print:hidden">
    <UnsavedChangesGuard formId={id} isDirty={isDirty} />
    <fieldset disabled={isPending} className="m-0 min-w-0 border-0 p-0">
      <PaperFrame label={sources ? "ตรวจก่อนบันทึก" : label} isForm={!sources} paper={<>{sources && <PaperHint sources={sources} />}
        <div ref={paperRef} onKeyDown={event => { if (event.key === "Enter" && event.target instanceof HTMLInputElement) event.preventDefault(); /* Enter in one place must not issue the document */ }}>{paper}</div></>}>
        <PaperSide>{side}{sources && <ValueSources sources={sources} />}</PaperSide>
        <PaperFinish title={title} note={stop?.why ?? note} tone={!stop ? "ready" : stop.isTick ? "wait" : "stop"} error={sent === label && !isErrorOver ? state.error : ""} fix={state.fix}>
          {remedy}
          <Button type="submit" size="auto" aria-disabled={!!stop || undefined} className="aria-disabled:opacity-60"
            onClick={event => { if (!stop) return; event.preventDefault(); if (stop.field) goTo(stop.field); else stop.onGo?.(); }}>{isPending ? "กำลังบันทึก…" : label}</Button>
        </PaperFinish>
      </PaperFrame>
    </fieldset>
  </form>;
}
