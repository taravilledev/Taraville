/** The Taraville standard contract text holds one clause per line; a typed "ข้อ N." prefix is dropped because the paper numbers clauses itself. */
export const splitClauses = (text: string) => text.split("\n").map(line => line.replace(/^\s*ข้อ\s*\d+\.?\s*/, "").trim()).filter(Boolean);
/** One clause per line, so a line break inside a clause becomes a space. */
export const joinClauses = (clauses: string[]) => clauses.map(clause => clause.replace(/\s*\n\s*/g, " ").trim()).filter(Boolean).join("\n");
/** Taraville's own clauses start here; 1–3 are fixed on the paper. */
export const firstClauseNumber = 4;
/** Where the company form leaves the count of missed instalments open (clause 5): each contract has its own number there. */
export function missedCountGap(clauses: string[]) {
  for (const [index, clause] of clauses.entries()) {
    const gap = /(?:\.{4,}|…{2,}|_{4,})(?=\s*งวด)/.exec(clause);
    if (gap) return { index, before: clause.slice(0, gap.index), after: clause.slice(gap.index + gap[0].length) };
  }
  return null;
}
/** Paper numbers of the clauses that still hold a dotted or underlined gap to write in by hand; the count of missed instalments is typed on the contract. */
export function blankClauseNumbers(text: string) {
  const clauses = splitClauses(text), gap = missedCountGap(clauses);
  return clauses.flatMap((clause, index) => /\.{4,}|…{2,}|_{4,}/.test(index === gap?.index ? gap.before + gap.after : clause) ? [firstClauseNumber + index] : []);
}
