"use client";

import { useContext, useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { toast } from "sonner";
import { PaperLink, PaperShut, type Shut } from "./contract-places";
import { EditPanel, type PanelTarget } from "./edit-panel";
import type { ValueSource } from "./paper-frame";
import { KeepTyped } from "./task-body";

/** The form that keeps a value, or why this person cannot open it. */
export type Panel = { title: string } & ({ note: string; form: ReactNode; shut?: undefined } | { shut: Shut });
type Opened = { before: Map<string, string[]>; link: HTMLElement; top: number; panels: object; saved?: string };
type Options<Name extends string> = {
  paper: RefObject<HTMLElement | null>;
  /** They come from the server with the paper's own values, so a new object after a save means the page behind the panel is fresh. */
  panels: Record<Name, Panel>;
  /** What is left to do after a save, for the message. */
  next?: string;
  /** Messages for saves that redo a document instead of changing a value, by RPC name. */
  redone?: Record<string, string>;
  onSaved?: () => void;
};
const wordsOf = (paper: HTMLElement) => [...paper.querySelectorAll<HTMLElement>("[data-go]")];
/** What a word stands for: a clause is pressed by its number alone. */
const textOf = (word: HTMLElement) => (word.dataset.go === "text.clause" ? word.parentElement : word)?.textContent ?? "";

/**
 * The words on a paper that are kept elsewhere, and the forms that open over it when one is pressed. After a save, every word that
 * followed the change turns green and the page stays where it was (ADR 0096).
 */
export function usePaperPanels<Name extends string>({ paper, panels, next, redone, onSaved }: Options<Name>) {
  const [panel, setPanel] = useState<{ name: Name; target: PanelTarget } | null>(null);
  const [saves, setSaves] = useState(0);
  const opened = useRef<Opened | null>(null);
  const keepTyped = useContext(KeepTyped);

  useEffect(() => {
    const was = opened.current;
    if (!was?.saved || was.panels === panels) return;
    opened.current = null;
    keepTyped(false);
    if (!paper.current) return;
    const changed = wordsOf(paper.current).filter(word => !was.before.get(word.dataset.go ?? "")?.includes(textOf(word)));
    changed.forEach(word => word.setAttribute("data-hit", ""));
    if (was.link.isConnected) window.scrollBy(0, was.link.getBoundingClientRect().top - was.top);
    toast.success(redone?.[was.saved] ?? `บันทึกแล้ว${changed.length ? ` ค่าที่เปลี่ยนตามเป็นสีเขียว ${changed.length} จุด` : ""}`, { description: next });
  }, [paper, panels, saves, next, redone, keepTyped]);

  const clearMarks = () => paper.current?.querySelectorAll("[data-hit]").forEach(word => word.removeAttribute("data-hit"));
  function open(name: Name, target: PanelTarget, link: HTMLElement) {
    clearMarks();
    const before = new Map<string, string[]>();
    if (paper.current) for (const word of wordsOf(paper.current)) before.set(word.dataset.go ?? "", [...before.get(word.dataset.go ?? "") ?? [], textOf(word)]);
    opened.current = { before, link, top: link.getBoundingClientRect().top, panels };
    keepTyped(true);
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
    onSaved?.();
  }
  function close() {
    if (!opened.current?.saved) keepTyped(false);
    setPanel(null);
  }

  /** A printed value as a word to press. */
  const word = (name: Name, field: string, shown: ReactNode, item?: number) => {
    const { title, shut } = panels[name], id = `${name}.${field}`;
    return shut ? <PaperShut id={id} label={title} shut={shut}>{shown}</PaperShut> : <PaperLink id={id} label={title} onGo={link => open(name, { name: field, item }, link)}>{shown}</PaperLink>;
  };
  /** The same place in the list of where values come from. */
  const source = (label: string, name: Name, field: string): ValueSource => {
    const { shut } = panels[name];
    return shut ? { name: label, why: shut.why } : { name: label, onEdit: button => open(name, { name: field }, button) };
  };
  const form = panel && panels[panel.name];
  /** Goes outside the page's own form: a form cannot hold another one. */
  const dialog = panel && form && !form.shut && <EditPanel title={form.title} note={form.note} target={panel.target} onClose={close} onSaved={saved}>{form.form}</EditPanel>;
  return { open, press, clearMarks, word, source, dialog };
}
