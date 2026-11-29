import { SURVEY_GROUPS, SURVEY_QUESTIONS, type Brand, type SurveyQuestion } from "./survey-questions";

type Survey = Record<string, string | string[]>;

/** One answer as text, with the "อื่นๆ" detail appended; empty when not answered. */
export function surveyAnswer(survey: Survey, key: string) {
  const value = survey[key];
  const answer = Array.isArray(value) ? value.join(" · ") : value;
  const other = survey[`${key}_other`];
  return [answer, typeof other === "string" ? other : undefined].filter(Boolean).join(" · ");
}

// Grouped as on the form (board LeadDetail); "channel" is shown in the contact card instead.
// Questions outside the groups (sales_staff, legacy answers) stay under "อื่นๆ" so no stored answer is hidden.
export function surveyAnswerGroups(brand: Brand, survey: Survey): { label: string; questions: SurveyQuestion[] }[] {
  const shown = SURVEY_QUESTIONS[brand].filter(question => question.key !== "channel" && (!question.legacy || survey[question.key]));
  const byKey = new Map(shown.map(question => [question.key, question]));
  const grouped = SURVEY_GROUPS[brand].map(group => ({ label: group.label, questions: group.keys.flatMap(key => byKey.get(key) ?? []) }));
  const inGroups = new Set(grouped.flatMap(group => group.questions.map(question => question.key)));
  return [...grouped, { label: "อื่นๆ", questions: shown.filter(question => !inGroups.has(question.key)) }].filter(group => group.questions.length);
}
