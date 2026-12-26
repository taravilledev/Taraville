import Link from "next/link";
import { Check } from "lucide-react";
import { collectionPoints } from "@/lib/sales/collection-points";
import { documentLibrary } from "@/lib/sales/document-library";
import { documentSteps, type DocumentStep } from "@/lib/sales/document-steps";
import type { SalesCase } from "@/lib/sales/models";
import { taskHref, taskLabel } from "@/lib/sales/tasks";
import { WorkCard } from "@/components/work-card";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { DocumentLibrary } from "./document-library";
import type { SummaryData } from "./task-link";

function StepRow({ step, number, sale }: { step: DocumentStep; number: number; sale: SalesCase }) {
  return <li className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
    <span aria-hidden="true" className={cn("grid size-6 flex-none place-items-center rounded-full text-xs font-bold", step.isDone ? "bg-success text-primary-foreground" : step.action ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground")}>
      {step.isDone ? <Check className="size-3.5" /> : number}</span>
    <span className="min-w-0 flex-[1_1_11rem] wrap-anywhere">{step.title}{step.isDone && <span className="sr-only"> เสร็จแล้ว</span>}<span className="block text-xs text-muted-foreground">{step.note}</span></span>
    {step.action && <Link className={cn(buttonVariants({ variant: "outline", size: "auto" }), "max-[640px]:ms-9")} href={taskHref(sale.id, step.action.name, step.action.row)} prefetch={false}>{taskLabel(step.action.name, sale.brand)}</Link>}
  </li>;
}

/** เอกสาร: the papers in the order they are made, then every paper made so far. */
export function CaseDocuments({ data }: { data: SummaryData }) {
  const { sale, finance, agreement, reservation, tasks } = data;
  if (!finance || !agreement) return null;
  const steps = documentSteps({ sale, finance, agreement, reservation, tasks, points: collectionPoints(data) });
  return <>
    {sale.status !== "cancelled" && <WorkCard title="ทำเอกสารตามลำดับ" note="ใบไหนทำได้ตอนนี้จะมีปุ่มให้กด">
      <ol className="m-0 list-none border-t p-0 pt-2">{steps.map((step, index) => <StepRow key={step.title} step={step} number={index + 1} sale={sale} />)}</ol></WorkCard>}
    <DocumentLibrary documents={documentLibrary(finance, agreement, sale.brand)} />
  </>;
}
