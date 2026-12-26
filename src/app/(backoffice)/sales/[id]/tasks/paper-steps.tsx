import { cn } from "@/lib/utils";

/** The numbered steps above a paper that takes more than one. With `onGo` each step is a button; `done` marks the steps already finished. */
export function PaperSteps({ label, steps, current, done, onGo }: { label: string; steps: string[]; current: number; done: (step: number) => boolean; onGo?: (step: number) => void }) {
  return <ol aria-label={label} className="m-0 flex list-none flex-wrap gap-x-8 gap-y-1 p-0 print:hidden">{steps.map((name, index) => {
    const step = index + 1, isCurrent = step === current;
    const inside = <><span className={cn("grid size-7 shrink-0 place-items-center rounded-full border-2 border-control-border", isCurrent && "border-primary bg-primary text-primary-foreground")}>{done(step) ? "✓" : step}</span>{name}</>;
    const look = "flex min-h-(--tap-min) items-center gap-2 text-muted-foreground aria-[current=step]:font-bold aria-[current=step]:text-foreground";
    return <li key={name}>{onGo
      ? <button type="button" aria-current={isCurrent ? "step" : undefined} onClick={() => onGo(step)} className={cn(look, "cursor-pointer border-0 bg-transparent p-0 text-start")}>{inside}</button>
      : <span aria-current={isCurrent ? "step" : undefined} className={look}>{inside}</span>}</li>;
  })}</ol>;
}
