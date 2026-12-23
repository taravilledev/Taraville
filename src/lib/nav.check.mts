import assert from "node:assert/strict";
// @ts-expect-error Node runs this check directly.
import { activeHref, navItems } from "./nav.ts"

const executive = navItems("executive")
assert.deepEqual(executive.map(item => item.label), ["ภาพรวม", "รับลูกค้า", "เรื่องจากเว็บไซต์", "ลูกค้า (Lead)", "โครงการ", "การเงินบ้านคุณภาพ", "รายงาน Lead", "สต็อก", "ค่าใช้จ่ายก่อสร้าง", "ตั้งค่า"])
assert.deepEqual(executive.map(item => item.href), ["/dashboard", "/walkin", "/walkin/enquiries", "/leads", "/sales", "/summary", "/leads/report", "/stock", "/costs", "/sales/settings"])
assert.deepEqual(executive.find(item => item.href === "/stock")?.children?.map(child => child.href), ["/stock/on-hand", "/stock/projects", "/stock/catalog"])
// flow-to-be §3.9: Staff (stored role "sale", ADR 0080) sees ตั้งค่า; there is no Stock-only menu any more.
assert.deepEqual(navItems("sale").map(item => item.label), ["หน้าหลัก", "รับลูกค้า", "เรื่องจากเว็บไซต์", "ลูกค้า (Lead)", "โครงการ", "รายงาน Lead", "ตั้งค่า"])
// Staff sees Stock only while stock.view is on (the default); switching it off hides it; the item sits before ตั้งค่า and carries the same sub-links as an Executive.
const noGrants = { view: false, cost_view: false, receive: false, issue: false, product_maintain: false, supplier_maintain: false, project_maintain: false, is_executive: false }
assert.deepEqual(navItems("sale", noGrants), navItems("sale"))
assert.deepEqual(navItems("sale", null), navItems("sale"))
const saleWithView = navItems("sale", { ...noGrants, view: true })
assert.deepEqual(saleWithView.map(item => item.href), ["/dashboard", "/walkin", "/walkin/enquiries", "/leads", "/sales", "/leads/report", "/stock", "/sales/settings"])
assert.deepEqual(saleWithView.find(item => item.href === "/stock")?.children, executive.find(item => item.href === "/stock")?.children)

// ค่าใช้จ่ายก่อสร้าง needs the cost grant on top of the view grant (ADR 0094).
assert.deepEqual(navItems("sale", { ...noGrants, view: true, cost_view: true }).map(item => item.href).slice(-3), ["/stock", "/costs", "/sales/settings"])
assert.ok(!navItems("sale", { ...noGrants, cost_view: true }).some(item => item.href === "/costs"))

const cases: [string, string | undefined][] = [
  ["/leads/report", "/leads/report"],
  ["/leads/1a2b", "/leads"],
  ["/sales/settings/catalog", "/sales/settings"],
  ["/sales/1a2b", "/sales"],
  ["/summary", "/summary"],
  ["/stock", "/stock"],
  ["/stock/catalog/products/1a2b", "/stock"],
  ["/costs/projects", "/costs"],
  ["/walkin/enquiries", "/walkin/enquiries"],
  ["/walkin", "/walkin"],
  ["/dashboard", "/dashboard"],
  ["/dashboardx", undefined],
  ["/account/password", undefined],
]
for (const [pathname, expected] of cases) assert.equal(activeHref(pathname, executive), expected, pathname)
const stockChildren = executive.find(item => item.href === "/stock")?.children ?? []
assert.equal(activeHref("/stock/catalog/products/1a2b", stockChildren), "/stock/catalog")
assert.equal(activeHref("/stock", stockChildren), undefined)
assert.equal(activeHref("/stock/projects", saleWithView), "/stock")
assert.equal(activeHref("/stock/on-hand", stockChildren), "/stock/on-hand")
console.log("nav.check passed")
