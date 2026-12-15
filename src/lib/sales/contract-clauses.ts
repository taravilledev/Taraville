/** The Taraville standard contract text holds one clause per line; a typed "ข้อ N." prefix is dropped because the paper numbers clauses itself. */
export const splitClauses = (text: string) => text.split("\n").map(line => line.replace(/^\s*ข้อ\s*\d+\.?\s*/, "").trim()).filter(Boolean);
/** One clause per line, so a line break inside a clause becomes a space. */
export const joinClauses = (clauses: string[]) => clauses.map(clause => clause.replace(/\s*\n\s*/g, " ").trim()).filter(Boolean).join("\n");
/** Taraville's own clauses start here; 1–3 are fixed on the paper. */
export const firstClauseNumber = 4;
/** Paper numbers of the clauses that still hold a dotted or underlined gap from the company form. */
export const blankClauseNumbers = (text: string) => splitClauses(text).flatMap((clause, index) => /\.{4,}|…{2,}|_{4,}/.test(clause) ? [firstClauseNumber + index] : []);
