"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { toast } from "sonner";
import type { PanelTarget } from "./edit-panel";

type Opened = { before: Map<string, string[]>; link: HTMLElement; top: number; version: object; saved?: string };
type Options = {
  paper: RefObject<HTMLElement | null>;
  /** What the paper is drawn from. A new object after a save means the page behind the panel is fresh. */
  version: object;
  /** What is left to do after a save, for the message. */
  next: string;
  /** Messages for saves that redo a document instead of changing a value, by RPC name. */
  redone?: Record<string, string>;
  onSaved: () => void;
};
const wordsOf = (paper: HTMLElement) => [...paper.querySelectorAll<HTMLElement>("[data-go]")];
/** What a word stands for: a clause is pressed by its number alone. */
const textOf = (word: HTMLElement) => (word.dataset.go === "text.clause" ? word.parentElement : word)?.textContent ?? "";

/** The forms that open over a paper at the word that was pressed. After a save, every word that followed the change turns green and the page stays where it was (ADR 0096). */
export function usePaperPanels<Name extends string>({ paper, version, next, redone, onSaved }: Options) {
  const [panel, setPanel] = useState<{ name: Name; target: PanelTarget } | null>(null);
  const [saves, setSaves] = useState(0);
  const opened = useRef<Opened | null>(null);

  useEffect(() => {
    const was = opened.current;
    if (!was?.saved || was.version === version || !paper.current) return;
    opened.current = null;
    const changed = wordsOf(paper.current).filter(word => !was.before.get(word.dataset.go ?? "")?.includes(textOf(word)));
    changed.forEach(word => word.setAttribute("data-hit", ""));
    if (was.link.isConnected) window.scrollBy(0, was.link.getBoundingClientRect().top - was.top);
    toast.success(redone?.[was.saved] ?? `บันทึกแล้ว${changed.length ? ` ค่าที่เปลี่ยนตามเป็นสีเขียว ${changed.length} จุด` : ""}`, { description: next });
  }, [paper, version, saves, next, redone]);

  const clearMarks = () => paper.current?.querySelectorAll("[data-hit]").forEach(word => word.removeAttribute("data-hit"));
  function open(name: Name, target: PanelTarget, link: HTMLElement) {
    clearMarks();
    const before = new Map<string, string[]>();
    if (paper.current) for (const word of wordsOf(paper.current)) before.set(word.dataset.go ?? "", [...before.get(word.dataset.go ?? "") ?? [], textOf(word)]);
    opened.current = { before, link, top: link.getBoundingClientRect().top, version };
    setPanel({ name, target });
  }
  /** Goes to a word on the paper and presses it: it opens its form, or says why it is shut. */
  function press(id: string) {
    const word = paper.current?.querySelector<HTMLElement>(`[data-go="${id}"]`);
    word?.scrollIntoView({ block: "center" });
    word?.focus({ preventScroll: true });
    word?.click();
  }
  function saved(call: string) {
    if (opened.current) opened.current.saved = call;
    setSaves(count => count + 1);
    onSaved();
  }
  return { panel, open, press, saved, clearMarks, close: () => setPanel(null) };
}
