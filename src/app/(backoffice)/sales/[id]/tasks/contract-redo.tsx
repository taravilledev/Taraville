"use client";

import Link from "next/link";
import { Button, buttonVariants } from "@/components/ui/button";
import type { Shut } from "./contract-places";
import type { PanelTarget } from "./edit-panel";

/** What no longer matches after a change, in the order it has to be redone. */
export type Needs = "summary" | "booking" | "money";
export const redoTitles: Record<Needs, string> = { summary: "ต้องทำสรุปการจองและสัญญาจองใหม่ก่อนพิมพ์", booking: "ต้องทำสัญญาจองใหม่ก่อนพิมพ์", money: "ต้องรับเงินจองให้ครบก่อนพิมพ์" };
const reasons: Record<Needs, string> = { summary: "ราคา แปลง โครงการ หรือแบบบ้าน ไม่ตรงกับสรุปการจองฉบับล่าสุด", booking: "สรุปการจองไม่ตรงกับสัญญาจองฉบับที่ลงนามไว้", money: "เงินจองที่รับแล้วยังไม่ครบตามสรุปการจอง" };

export function ContractRedo({ needs, title = redoTitles[needs], caseId, shut, onOpen }: { needs: Needs; title?: string; caseId: string; shut?: Shut; onOpen: (name: "summary" | "reserve", target: PanelTarget, link: HTMLElement) => void }) {
  return <section role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-warn-line bg-warn-tint p-4">
    <div className="min-w-0 flex-[1_1_20rem]"><strong>{title}</strong><p className="m-0">{reasons[needs]}</p></div>
    {needs === "money" ? <Link className={buttonVariants({ size: "auto" })} href={`/sales/${caseId}?task=prepare-payment`} prefetch={false}>ไปรับเงินจอง</Link>
      : shut ? <p className="m-0">{shut.why}</p>
      : <Button type="button" size="auto" onClick={event => needs === "summary" ? onOpen("summary", { name: "booking" }, event.currentTarget) : onOpen("reserve", { name: "has_id_card" }, event.currentTarget)}>
        {needs === "summary" ? "ทำสรุปการจองใหม่" : "ทำสัญญาจองใหม่"}</Button>}
  </section>;
}
