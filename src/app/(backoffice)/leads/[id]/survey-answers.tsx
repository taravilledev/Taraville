import { displayLabel, type Brand } from "@/lib/walkin/survey-questions";
import { surveyAnswer, surveyAnswerGroups } from "@/lib/walkin/survey-answers";

const dlClass = "m-0 grid grid-cols-[repeat(auto-fit,minmax(min(100%,240px),1fr))] gap-x-6 [&>div]:border-b [&>div]:py-4 [&_dd]:m-0 [&_dd]:mt-2 [&_dd]:whitespace-pre-wrap [&_dd]:[overflow-wrap:anywhere] [&_dt]:text-sm [&_dt]:font-semibold [&_dt]:text-muted-foreground";

export function SurveyAnswers({ brand, survey }: { brand: Brand; survey: Record<string, string | string[]> }) {
  return <div className="grid gap-6">{surveyAnswerGroups(brand, survey).map(group => <section key={group.label} aria-label={group.label}>
    <h3 className="m-0 text-md font-semibold">{group.label}</h3>
    <dl className={dlClass}>{group.questions.map(question =>
      <div key={question.key}><dt>{displayLabel(question)}</dt><dd>{surveyAnswer(survey, question.key) || "ไม่ได้ระบุ"}</dd></div>)}</dl>
  </section>)}</div>;
}
