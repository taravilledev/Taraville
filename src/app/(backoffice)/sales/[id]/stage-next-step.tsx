import Link from "next/link";
import type { NextStep } from "@/lib/sales/case-progress";
import { taskHref, taskLabel } from "@/lib/sales/tasks";
import { waitedFor } from "@/lib/walkin/lead-list";
import { buttonVariants } from "@/components/ui/button";
import { StepBlockedNotice } from "./step-blocked-notice";

/** The single next step of a project, above the stage bar on every tab. `waitingSince` is null when nothing records the day it began. */
export function StageNextStep({ caseId, brand, step, waitingSince, isExecutive }: {
  caseId: string; brand: "BAAN_KUNAPAP" | "TARAVILLE"; step: NextStep | null; waitingSince: string | null; isExecutive: boolean;
}) {
  if (!step) return null;
  if (step.kind === "done") return <p className="m-0 text-sm text-muted-foreground">{step.title}</p>;
  const href = step.task ? taskHref(caseId, step.task, step.row) : `/sales/${caseId}?tab=${step.tab}${step.anchor ? `#${step.anchor}` : ""}`;
  return <section className="flex flex-wrap items-center justify-between gap-4 rounded-lg border bg-primary-tint px-5 py-4" aria-labelledby="next-step">
    <div className="grid max-w-[720px] gap-1">
      <p className="m-0 flex flex-wrap gap-x-2 text-xs text-primary"><span id="next-step" className="font-semibold">งานถัดไป</span>{waitingSince && <span>{waitedFor(waitingSince)}</span>}</p>
      <strong className="text-lg">{step.title}</strong>
      {step.hint && <span className="text-sm text-muted-foreground">{step.hint}</span>}
      {!step.allowed && step.kind !== "wait" && <StepBlockedNotice isExecutive={isExecutive} />}
    </div>
    {step.allowed && <Link className={buttonVariants({ size: "auto" })} href={href} prefetch={false}>
      {step.task ? taskLabel(step.task, brand) : step.kind === "reserve" ? "ทำสัญญาจอง" : "ไปทำขั้นนี้"}</Link>}
  </section>;
}
