import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { z } from "zod";

const source = readFileSync(new URL("./models.ts", import.meta.url), "utf8");
const pick = (name: string) => source.match(new RegExp(`export const ${name} = ([\\s\\S]*?)(?: as const)?;\\n`))?.[1];
const labels = runInNewContext(`(${pick("capabilityLabels")})`);
const capabilitySchema = runInNewContext(pick("capabilitySchema")!.replace(" as [Capability, ...Capability[]]", ""), { z, capabilityLabels: labels });
const stored = runInNewContext(pick("storedCapabilitiesSchema")!, { z, capabilityLabels: labels, capabilitySchema });

const known = { action: "case.view", enabled: true, scope: "own" };
assert.deepEqual(stored.parse([known, { action: "future.action", enabled: true, scope: "all" }]), [known], "unknown action is skipped");
assert.deepEqual(stored.parse([{ action: "toString", enabled: true, scope: "all" }]), [], "prototype keys are not actions");
assert.equal(stored.safeParse([{ ...known, scope: "team" }]).success, false, "a known action still validates strictly");
assert.equal(capabilitySchema.safeParse({ action: "future.action", enabled: true, scope: "all" }).success, false, "writes stay strict");
console.log("PASS: stored grants skip unknown actions; known rows and writes stay strict");
