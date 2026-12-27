"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { projectSteps, type CaseTab } from "@/lib/sales/case-progress";
import { caseTabs, stageTabs } from "@/lib/sales/case-navigation";
import type { SalesCase } from "@/lib/sales/models";
import * as styles from "./stage-bar-styles";

type Props = {
  caseId: string; brand: SalesCase["brand"]; current: number; selected: CaseTab;
  /** A count that says more than the state of a stage, such as the instalments paid. Not shown before the stage is reached. */
  notes?: Partial<Record<CaseTab, string>>;
  documentCount: number; waiting?: number;
  /** The house can be handed over while money is owed, before its stage is reached (ADR 0076, 0097). */
  isHandedOver?: boolean;
  isStopped?: boolean;
  /** Work moves on before the design fee is paid (ADR 0058), so the passed stage keeps a warning until it is. */
  isDesignOwed?: boolean;
};
const stateNotes = { done: "เสร็จแล้ว", owed: "ค่าแบบยังไม่ครบ", now: "กำลังทำ", todo: "ยังไม่ถึง", stopped: "ปิดงานที่ขั้นนี้", skipped: "ไม่ได้ทำ" };

/** Stage bar: one tab per stage, then the tabs that cover the whole project. `current` is the stage count when complete, the stage it had reached when closed early (`isStopped`). */
export function StageBar({ caseId, brand, current, selected, notes = {}, documentCount, waiting = 0, isHandedOver = false, isStopped = false, isDesignOwed = false }: Props) {
  const steps = projectSteps(brand);
  const bar = useRef<HTMLElement>(null);
  // On a phone the bar is wider than the screen: bring the open tab to its middle. Only the bar moves, so a link to a card (#pending) keeps its place.
  useEffect(() => {
    const nav = bar.current, open = nav?.querySelector("[aria-current]")?.getBoundingClientRect();
    if (!nav || !open) return;
    const box = nav.getBoundingClientRect();
    nav.scrollLeft += open.left + open.width / 2 - box.left - box.width / 2;
  }, [selected]);
  return <nav ref={bar} className={styles.bar} aria-label="ขั้นของโครงการ">
    {caseTabs[brand].map(tab => {
      const index = stageTabs[brand].indexOf(tab);
      const link = { className: styles.tab, href: `/sales/${caseId}?tab=${tab}`, prefetch: false, "aria-current": tab === selected ? "page" as const : undefined };
      if (index === -1) return <Link key={tab} {...link} data-state="util">
        <span className={styles.note}>{tab === "documents" ? `${documentCount} ฉบับ` : waiting > 0 ? `รอลูกค้าจ่าย ${waiting} ใบ` : "ทั้งโครงการ"}</span>
        <span>{tab === "documents" ? "เอกสาร" : "การเงิน"}</span>
      </Link>;
      const state = index < current ? isDesignOwed && tab === "design" ? "owed" : "done" : index === current ? isStopped ? "stopped" : "now" : isStopped ? "skipped" : "todo";
      return <Link key={tab} {...link} data-state={state}>
        <span className={styles.note}><span className={styles.badge} aria-hidden="true">{state === "done" ? "✓" : state === "owed" ? "!" : state === "stopped" ? "×" : index + 1}</span>
          {isHandedOver && state !== "done" && index === steps.length - 1 ? "ส่งมอบแล้ว" : state === "todo" || state === "stopped" || state === "skipped" ? stateNotes[state] : notes[tab] ?? stateNotes[state]}</span>
        <span>{steps[index]}</span>
      </Link>;
    })}
  </nav>;
}
