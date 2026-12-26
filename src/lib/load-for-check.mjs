import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { createElement } from "react";
import ts from "typescript";

const src = dirname(dirname(fileURLToPath(import.meta.url)));
const installed = createRequire(import.meta.url);

/**
 * For `*.check.mts`: loads a component under `src` together with everything it imports, so a check renders the real thing.
 * `stubs` replace a module by the name it is imported with (server actions, uploads); stylesheets come out empty.
 * @param {Record<string, unknown>} stubs
 * @returns {(path: string) => unknown}
 */
export function loadWith(stubs = {}) {
  const loaded = new Map();
  const replaced = { "next/link": { default: ({ prefetch: _prefetch, ...props }) => { void _prefetch; return createElement("a", props); } }, ...stubs };
  const load = file => {
    const kept = loaded.get(file);
    if (kept) return kept;
    const exports = {};
    loaded.set(file, exports);
    const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } });
    runInNewContext(outputText, { exports, crypto, URL, URLSearchParams, FormData, require: name => {
      if (name in replaced) return replaced[name];
      if (name.endsWith(".css")) return { default: {} };
      if (!name.startsWith("@/") && !name.startsWith(".")) return installed(name);
      const base = name.startsWith("@/") ? join(src, name.slice(2)) : join(dirname(file), name);
      const found = [`${base}.ts`, `${base}.tsx`].find(existsSync);
      if (!found) throw new Error(`${file} imports ${name}, which is not under src`);
      return load(found);
    } });
    return exports;
  };
  return path => load(join(src, path));
}
