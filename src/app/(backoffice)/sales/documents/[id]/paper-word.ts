import type { ReactNode } from "react";

/** Where a value on a paper is kept: a form that opens over it, or a record that can no longer change (ADR 0096). */
export type PanelSource = "customer" | "sale" | "unit" | "plot" | "summary" | "project" | "company" | "accounts" | "deal" | "paid";
/** Turns a printed value into a word to press while its paper is being filled in; `name` is the field that keeps it. */
export type PaperWord = (source: PanelSource, name: string, shown: ReactNode, item?: number) => ReactNode;
/** A printed paper leaves every value as it is. */
export const asPrinted: PaperWord = (_source, _name, shown) => shown;
