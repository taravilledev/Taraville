import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const exports: Record<string, unknown> = {};
runInNewContext(ts.transpileModule(readFileSync(new URL("./house-type.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText, { exports }, { timeout: 1000 });
const { propertyTypeOf } = exports as typeof import("./house-type");

assert.equal(propertyTypeOf("บ้านเดี่ยวชั้นเดียว"), "บ้านเดี่ยวชั้นเดียว");
assert.equal(propertyTypeOf("นิวเจน บ้านเดี่ยว2ชั้น (ทดลอง)"), "บ้านเดี่ยว 2 ชั้น", "spacing and other words around the type do not matter");
assert.equal(propertyTypeOf("ทาวน์โฮม 2 ชั้น"), "ทาวน์โฮม 2 ชั้น");
for (const name of ["A-01", "บ้านเดี่ยว", "บ้านเดี่ยว 3 ชั้น", "", null, undefined]) assert.equal(propertyTypeOf(name), undefined, `${name} names no type on the form`);
console.log("PASS: house type on the Taraville receipt");
