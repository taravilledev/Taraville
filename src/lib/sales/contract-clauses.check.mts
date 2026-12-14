import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const source = readFileSync(new URL("./contract-clauses.ts", import.meta.url), "utf8");
const exports: Record<string, unknown> = {};
vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, { exports });
const { splitClauses, joinClauses } = exports as typeof import("./contract-clauses");

assert.deepEqual([...splitClauses("ข้อ 4. แรก\n\n  ข้อ 12 สอง  \nสาม")], ["แรก", "สอง", "สาม"], "drops typed numbers and blank lines");
assert.deepEqual([...splitClauses("")], []);
assert.equal(joinClauses(["หนึ่ง\nต่อ", " ", "สอง"]), "หนึ่ง ต่อ\nสอง", "a clause stays on one line");
assert.deepEqual([...splitClauses(joinClauses(["a", "b"]))], ["a", "b"]);
console.log("contract-clauses.check: PASS");
