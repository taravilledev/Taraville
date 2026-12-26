import assert from "node:assert/strict";
// @ts-expect-error Node runs this check directly.
import { activeHref, navItems, navMenu } from "./nav.ts"

type Menu = ReturnType<typeof navMenu>
const hrefs = (nav: Menu) => nav.groups.map(group => [group.label, ...group.items.map(item => item.href)])
const jobs = (nav: Menu) => nav.jobs.map(job => job.href)
const SELL = ["งานขาย", "/walkin/enquiries", "/leads", "/sales"]

const executive = navMenu("executive")
assert.deepEqual(executive.groups.map(group => group.items.map(item => item.label)), [
  ["ภาพรวม", "รายงาน"],
  ["เรื่องจากเว็บไซต์", "ลูกค้า (Lead)", "โครงการ"],
  ["ไซต์ก่อสร้าง", "ค่าใช้จ่าย", "บิลซื้อ", "ของในคลัง", "สินค้าและผู้ขาย"],
])
assert.deepEqual(hrefs(executive), [["", "/dashboard", "/reports"], SELL,
  ["ก่อสร้าง", "/stock/projects", "/costs", "/stock/bills", "/stock/on-hand", "/stock/catalog"]])
assert.deepEqual(jobs(executive), ["/stock/bills/new", "/costs?drawer=record", "/stock/issue"])

// Staff (stored role "sale", ADR 0080): ก่อสร้าง follows the grants, and an empty group shows no heading.
const none = { view: false, cost_view: false, receive: false, issue: false, product_maintain: false, supplier_maintain: false, project_maintain: false, is_executive: false }
const STORE = ["ก่อสร้าง", "/stock/projects", "/stock/on-hand", "/stock/catalog"]
const staff: [string, Partial<typeof none> | null, string[] | null, string[]][] = [
  ["no access row", null, null, []],
  ["no grant", {}, null, []],
  ["grants without view", { cost_view: true, receive: true, issue: true }, null, []],
  ["view", { view: true }, STORE, []],
  ["view + issue", { view: true, issue: true }, STORE, ["/stock/issue"]],
  ["view + cost_view", { view: true, cost_view: true }, ["ก่อสร้าง", "/stock/projects", "/costs", "/stock/on-hand", "/stock/catalog"], []],
  ["view + receive, no cost_view", { view: true, receive: true }, STORE, []],
  ["view + cost_view + receive", { view: true, cost_view: true, receive: true },
    ["ก่อสร้าง", "/stock/projects", "/costs", "/stock/bills", "/stock/on-hand", "/stock/catalog"], ["/stock/bills/new", "/costs?drawer=record"]],
]
for (const [name, grants, build, staffJobs] of staff) {
  const nav = navMenu("sale", grants && { ...none, ...grants })
  assert.deepEqual(hrefs(nav), [["", "/dashboard"], [...SELL, "/leads/report"], ...(build ? [build] : [])], name)
  assert.deepEqual(jobs(nav), staffJobs, name)
  assert.equal(nav.settings.href, "/sales/settings/catalog", name)
}
assert.equal(navMenu("sale").groups[0].items[0].label, "หน้าหลัก")

const cases: [string, string | undefined][] = [
  ["/dashboard", "/dashboard"],
  ["/dashboardx", undefined],
  ["/reports", "/reports"],
  ["/reports/bills", "/reports"],
  ["/summary", "/reports"],
  ["/walkin", undefined],
  ["/walkin/enquiries", "/walkin/enquiries"],
  ["/leads/1a2b", "/leads"],
  ["/leads/report", "/reports"],
  ["/sales/1a2b", "/sales"],
  ["/sales/settings/catalog", "/sales/settings/catalog"],
  ["/sales/settings/permissions", "/sales/settings/catalog"],
  ["/costs/projects", "/costs"],
  ["/stock/projects/1a2b", "/stock/projects"],
  ["/stock/bills/new", "/stock/bills"],
  ["/stock/on-hand", "/stock/on-hand"],
  ["/stock/issue", "/stock/on-hand"],
  ["/stock/slips/1a2b", "/stock/on-hand"],
  ["/stock/catalog/products/1a2b", "/stock/catalog"],
  ["/stock/opening", "/sales/settings/catalog"],
  ["/stock/settings", "/sales/settings/catalog"],
  ["/account/password", undefined],
]
for (const [pathname, expected] of cases) assert.equal(activeHref(pathname, navItems(executive)), expected, pathname)
console.log("nav.check passed")
