import { displayLabel, type Brand } from "@/lib/walkin/survey-questions";
import { surveyAnswer, surveyAnswerGroups } from "@/lib/walkin/survey-answers";
import { cn } from "@/lib/utils";
import { detailCardClass } from "./section-title";

export function SurveyAnswers({ brand, survey }: { brand: Brand; survey: Record<string, string | string[]> }) {
  return <div className={cn(detailCardClass, "@container/answers")}>{surveyAnswerGroups(brand, survey).map(group =>
    <section key={group.label} aria-label={group.label} className="grid gap-x-5 gap-y-2 px-4 py-4 text-sm [&+section]:border-t @min-[560px]/answers:grid-cols-[7.5rem_minmax(0,1fr)]">
      <h3 className="m-0 text-sm font-semibold text-muted-foreground">{group.label}</h3>
      <dl className="m-0 grid gap-2">{group.questions.map(question => {
        const answer = surveyAnswer(survey, question.key);
        return <div key={question.key} className="grid gap-x-5 @min-[560px]/answers:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <dt className="text-muted-foreground">{displayLabel(question)}</dt>
          <dd className={cn("m-0 whitespace-pre-wrap wrap-anywhere", answer ? "font-medium" : "text-muted-foreground")}>{answer || "ไม่ได้ระบุ"}</dd></div>;
      })}</dl>
    </section>)}</div>;
}
