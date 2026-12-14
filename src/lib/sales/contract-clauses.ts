/** The Taraville standard contract text holds one clause per line; a typed "ข้อ N." prefix is dropped because the paper numbers clauses itself. */
export const splitClauses = (text: string) => text.split("\n").map(line => line.replace(/^\s*ข้อ\s*\d+\.?\s*/, "").trim()).filter(Boolean);
/** One clause per line, so a line break inside a clause becomes a space. */
export const joinClauses = (clauses: string[]) => clauses.map(clause => clause.replace(/\s*\n\s*/g, " ").trim()).filter(Boolean).join("\n");
