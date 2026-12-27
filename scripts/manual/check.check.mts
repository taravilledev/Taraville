import assert from "node:assert/strict";
// @ts-expect-error Node runs this check directly.
import { brokenLinks, missingLabels, readPage, stalePages, taskGaps } from "./check.mts";

const page = readPage("manual/a.md", `---
title: "A"
covers:
  - src/app/(backoffice)/stock/catalog/
notLabels:
  - "คำเน้น"
---
กด **เพิ่มสินค้า** แล้วดู **คำเน้น** และ **เพิ่มสินค้า**
![ภาพ](../../../shots/stock-03-a.png)
`);
assert.deepEqual(page.covers, ["src/app/(backoffice)/stock/catalog/"]);
assert.deepEqual(page.labels, ["เพิ่มสินค้า", "คำเน้น"]);
assert.deepEqual(page.notLabels, ["คำเน้น"]);
assert.deepEqual(page.shots, ["stock-03-a"]);
const screen = "src/app/(backoffice)/stock/catalog/page.tsx";
assert.deepEqual(stalePages([page], [screen]), [page]);
assert.deepEqual(stalePages([page], [screen, "manual/a.md"]), []);
assert.deepEqual(stalePages([page], ["src/app/(backoffice)/stock/bills/page.tsx"]), []);
const elsewhere = { path: "src/app/(backoffice)/stock/issue/page.tsx", text: "<button>+ เพิ่มสินค้า</button>" };
assert.deepEqual(missingLabels(page, [{ path: screen, text: 'label="เพิ่มสินค้า"' }]), []);
assert.deepEqual(missingLabels(page, [{ path: screen, text: 'title="เพิ่มสินค้าใหม่" label="สร้างสินค้า"' }, elsewhere]), ["เพิ่มสินค้า"]);
const linked = (path: string, link: string) => readPage(path, `---\ntitle: "A"\n---\n[ดู](${link})\n`);
const [index, bills, costs] = [linked("docs/stock/index.md", "./bills/"), linked("docs/stock/bills.md", "../costs/"), linked("docs/stock/costs.md", "./bills/")];
assert.deepEqual([index, bills, costs].map(from => brokenLinks(from, [index, bills, costs])), [[], [], ["./bills/"]]);
const booking = readPage("manual/booking.md", `---\ntitle: "A"\ntasks:\n  - reserve\n  - gone\n---\n`);
assert.deepEqual(taskGaps([page, booking], ["reserve", "close"]), { missing: ["close"], unknown: ["gone"] });
assert.throws(() => readPage("manual/b.md", "no front matter"));
console.log("PASS: manual page rules");
