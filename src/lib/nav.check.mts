import assert from "node:assert/strict";
// @ts-expect-error Node runs this check directly.
import { activeHref, navItems } from "./nav.ts"

const executive = navItems("executive")
assert.deepEqual(executive.map(item => item.label), ["ภาพรวม", "รับลูกค้า", "ลูกค้า (Lead)", "โครงการ", "การเงินบ้านคุณภาพ", "รายงาน Lead", "สต็อก", "ตั้งค่า"])
assert.deepEqual(executive.map(item => item.href), ["/dashboard", "/walkin", "/leads", "/sales", "/summary", "/leads/report", "/stock", "/sales/settings"])
assert.deepEqual(executive.find(item => item.href === "/stock")?.children?.map(child => child.href), ["/stock/on-hand", "/stock/projects", "/stock/catalog"])
// flow-to-be §3.9: sales see ตั้งค่า (catalog editors and read-only viewers). The staff role sees Stock only (ADR 0068).
assert.deepEqual(navItems("sale").map(item => item.label), ["หน้าหลัก", "รับลูกค้า", "ลูกค้า (Lead)", "โครงการ", "รายงาน Lead", "ตั้งค่า"])
assert.deepEqual(navItems("staff").map(item => item.href), ["/stock", "/stock/on-hand", "/stock/projects", "/stock/catalog"])
// A sale user sees Stock only with the view grant; the item sits before ตั้งค่า and carries the same sub-links as an Executive.
const noGrants = { view: false, cost_view: false, receive: false, issue: false, product_maintain: false, supplier_maintain: false, project_maintain: false, is_executive: false }
assert.deepEqual(navItems("sale", noGrants), navItems("sale"))
assert.deepEqual(navItems("sale", null), navItems("sale"))
const saleWithView = navItems("sale", { ...noGrants, view: true })
assert.deepEqual(saleWithView.map(item => item.href), ["/dashboard", "/walkin", "/leads", "/sales", "/leads/report", "/stock", "/sales/settings"])
assert.deepEqual(saleWithView.find(item => item.href === "/stock")?.children, executive.find(item => item.href === "/stock")?.children)

const cases: [string, string | undefined][] = [
  ["/leads/report", "/leads/report"],
  ["/leads/1a2b", "/leads"],
  ["/sales/settings/catalog", "/sales/settings"],
  ["/sales/1a2b", "/sales"],
  ["/summary", "/summary"],
  ["/stock", "/stock"],
  ["/stock/catalog/products/1a2b", "/stock"],
  ["/dashboard", "/dashboard"],
  ["/dashboardx", undefined],
  ["/account/password", undefined],
]
for (const [pathname, expected] of cases) assert.equal(activeHref(pathname, executive), expected, pathname)
const stockChildren = executive.find(item => item.href === "/stock")?.children ?? []
assert.equal(activeHref("/stock/catalog/products/1a2b", stockChildren), "/stock/catalog")
assert.equal(activeHref("/stock", stockChildren), undefined)
assert.equal(activeHref("/stock/projects", navItems("staff")), "/stock/projects")
assert.equal(activeHref("/stock/on-hand", stockChildren), "/stock/on-hand")
console.log("nav.check passed")
