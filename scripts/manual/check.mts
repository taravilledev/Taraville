import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { pathToFileURL } from "node:url";

// Checks the manual without a browser or AI. Run from the repo root:
//   node scripts/manual/check.mts           every picture is used, and every bold label still exists in the app
//   node scripts/manual/check.mts <base>    also warns about pages whose screens changed since <base> while the page did not
export type ManualPage = { path: string; covers: string[]; notLabels: string[]; shots: string[]; labels: string[] };

const list = (head: string, key: string) => head.match(new RegExp(`^${key}:\\n((?: +- .+\\n?)+)`, "m"))?.[1].split("\n")
  .map(line => line.replace(/^ +- /, "").replace(/^"(.*)"$/, "$1").trim()).filter(Boolean) ?? [];

export function readPage(path: string, text: string): ManualPage {
  const [, head = "", body = ""] = text.match(/^---\n([\s\S]*?\n)---\n([\s\S]*)$/) ?? [];
  assert.ok(head, `${path}: no front matter`);
  return { path, covers: list(head, "covers"), notLabels: list(head, "notLabels"),
    shots: [...body.matchAll(/!\[[^\]]*\]\([^)]*\/shots\/([^)]+)\.png\)/g)].map(match => match[1]),
    labels: [...new Set([...body.matchAll(/\*\*([^*\n]+)\*\*/g)].map(match => match[1].trim()))] };
}

/** A page is stale when a file under one of its `covers` folders changed and the page did not. */
export const stalePages = (pages: ManualPage[], changed: string[]) => pages.filter(page => !changed.includes(page.path)
  && changed.some(file => page.covers.some(folder => file.startsWith(folder))));

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const files = (folder: string, ending: RegExp) => readdirSync(folder, { recursive: true, encoding: "utf8" })
    .filter(file => ending.test(file)).map(file => join(folder, file).replaceAll("\\", "/")).sort();
  const pages = files("manual/src/content/docs", /\.md$/).map(path => readPage(path, readFileSync(path, "utf8")));
  const problems: string[] = [];

  const used = pages.flatMap(page => page.shots);
  const taken = files("manual/src/shots", /\.png$/).map(path => basename(path, ".png"));
  for (const page of pages) for (const shot of page.shots) if (!taken.includes(shot)) problems.push(`${page.path}: picture ${shot} was not taken`);
  for (const shot of taken) if (!used.includes(shot)) problems.push(`picture ${shot} is on no page`);

  const source = files("src", /\.tsx?$/).map(path => readFileSync(path, "utf8")).join("\n");
  for (const page of pages) for (const label of page.labels) {
    if (!page.notLabels.includes(label) && !source.includes(label)) problems.push(`${page.path}: "${label}" is no longer in the app`);
  }

  const base = process.argv[2];
  if (base) {
    const changed = execFileSync("git", ["diff", "--name-only", `${base}...HEAD`], { encoding: "utf8" }).split("\n").filter(Boolean);
    for (const page of stalePages(pages, changed)) console.log(`::warning file=${page.path}::A screen this page describes changed; update the page or say in the PR why it still holds.`);
  }
  if (problems.length) { console.error(problems.join("\n")); process.exit(1); }
  console.log(`PASS: ${pages.length} pages, ${used.length} pictures`);
}
