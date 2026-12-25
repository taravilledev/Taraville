"use client";

import { useRef, useState, type ClipboardEvent, type KeyboardEvent } from "react";
import { flushSync } from "react-dom";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { splitItems } from "@/lib/sales/contract-form";
import { RemoveButton } from "@/components/ui/icon-button";
import { cn } from "@/lib/utils";
import { fill } from "./contract-places";

/** One box per item. It is posted and stored as one text with one line per item, as the papers number them. */
export function ItemBoxes({ name, label, defaultValue = "", isOnPaper }: { name: string; label: string; defaultValue?: string; /** The paper has its own heading and blue places. */ isOnPaper?: boolean }) {
  const list = useRef<HTMLFieldSetElement>(null);
  const [items, setItems] = useState(() => { const saved = splitItems(defaultValue); return saved.length ? saved : [""]; });
  function change(next: string[], focus: number) {
    flushSync(() => setItems(next.length ? next : [""])); // the box to focus is drawn by this change
    const boxes = list.current?.querySelectorAll("textarea");
    boxes?.[Math.max(0, Math.min(focus, boxes.length - 1))]?.focus();
  }
  const addAfter = (index: number) => change([...items.slice(0, index + 1), "", ...items.slice(index + 1)], index + 1);
  function onKeyDown(event: KeyboardEvent, index: number) {
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
    event.preventDefault();
    if (items[index].trim()) addAfter(index);
  }
  // A list copied from a chat becomes one box per line.
  function onPaste(event: ClipboardEvent, index: number) {
    const lines = splitItems(event.clipboardData.getData("text"));
    if (lines.length < 2) return;
    event.preventDefault();
    const kept = items[index].trim() ? [items[index]] : [];
    change([...items.slice(0, index), ...kept, ...lines, ...items.slice(index + 1)], index + kept.length + lines.length - 1);
  }
  return <fieldset ref={list} className="col-span-full m-0 grid min-w-0 gap-2 border-0 p-0">
    <legend className={isOnPaper ? "sr-only" : "mb-2 p-0 font-medium"}>{label}</legend>
    <input type="hidden" name={name} value={splitItems(items.join("\n")).join("\n")} />
    {items.map((item, index) => <div key={index} className="grid grid-cols-[1.75rem_minmax(0,1fr)_auto] items-start gap-1">
      <span className="pt-2 text-muted-foreground" aria-hidden="true">{index + 1}.</span>
      <Textarea rows={1} className={cn("min-h-(--tap-min) resize-none", isOnPaper && fill)} data-item-of={name} aria-label={`${label}ข้อ ${index + 1}`} value={item} maxLength={1000}
        onChange={event => setItems(items.map((other, position) => position === index ? event.target.value.replace(/\n/g, " ") : other))}
        onKeyDown={event => onKeyDown(event, index)} onPaste={event => onPaste(event, index)} />
      <RemoveButton label={`ลบ${label}ข้อ ${index + 1}`} onClick={() => change(items.filter((_, position) => position !== index), index - 1)} />
    </div>)}
    <Button type="button" variant="outline" className="min-h-(--tap-min) border-dashed" aria-label={`เพิ่ม${label}`}
      onClick={() => items[items.length - 1].trim() ? addAfter(items.length - 1) : change(items, items.length - 1)}><Plus size={18} aria-hidden /></Button>
  </fieldset>;
}
