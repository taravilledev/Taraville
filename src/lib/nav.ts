import type { StockAccess } from "@/lib/stock/access"

export type NavIcon = "home" | "overview" | "enquiries" | "leads" | "projects" | "report" | "settings" | "sites" | "costs" | "bills" | "store" | "products" | "issue"
// short: the name under the icon on the tablet rail. owns: paths outside href that belong to this item and light it.
export type NavItem = { href: string; label: string; icon: NavIcon; short?: string; owns?: string[] }
// jobs: what the arrow beside รับลูกค้า opens.
export type Nav = { groups: { label: string; items: NavItem[] }[]; settings: NavItem; jobs: NavItem[] }

// The staff manual is a public site of its own (ADR 0099); a release updates it.
export const MANUAL_URL = "https://taravilledev.github.io/Taraville/"

export const homeLabel = { executive: "ภาพรวม", sale: "หน้าหลัก" }

// ADR 0098: an Executive reads every report behind one item; Staff keep the Lead report, the only one they may open.
const REPORTS: NavItem = { href: "/reports", label: "รายงาน", icon: "report", owns: ["/summary", "/leads/report"] }
const LEAD_REPORT: NavItem = { href: "/leads/report", label: "รายงาน Lead", short: "รายงาน", icon: "report" }
const SELL: NavItem[] = [
  { href: "/walkin/enquiries", label: "เรื่องจากเว็บไซต์", short: "เว็บไซต์", icon: "enquiries" },
  { href: "/leads", label: "ลูกค้า (Lead)", short: "ลูกค้า", icon: "leads" },
  { href: "/sales", label: "โครงการ", icon: "projects" },
]
const SITES: NavItem = { href: "/stock/projects", label: "ไซต์ก่อสร้าง", short: "ไซต์", icon: "sites" }
const COSTS: NavItem = { href: "/costs", label: "ค่าใช้จ่าย", icon: "costs" }
const BILLS: NavItem = { href: "/stock/bills", label: "บิลซื้อ", icon: "bills" }
const STORE: NavItem = { href: "/stock/on-hand", label: "ของในคลัง", short: "คลัง", icon: "store", owns: ["/stock/issue", "/stock/slips"] }
const PRODUCTS: NavItem = { href: "/stock/catalog", label: "สินค้าและผู้ขาย", short: "สินค้า", icon: "products" }

const NEW_BILL: NavItem = { href: "/stock/bills/new", label: "บันทึกบิลซื้อ", icon: "bills" }
const NEW_COST: NavItem = { href: "/costs?drawer=record", label: "บันทึกค่าใช้จ่าย", icon: "costs" }
const ISSUE: NavItem = { href: "/stock/issue", label: "เบิกสินค้า", icon: "issue" }

// One menu, two named groups, every item opens its page directly (ADR 0095, design-system.md §5).
// Everyone sees ตั้งค่า, which opens the first tab: the pages decide which tabs open, so the menu needs no extra query. An Executive has every grant; a Staff
// user (stored role "sale", ADR 0080) gets ก่อสร้าง by the same grants its pages ask for. These links only hide; the RPCs still refuse.
export function navMenu(role: "sale" | "executive", access?: StockAccess | null): Nav {
  const isExecutive = role === "executive"
  const can = (...grants: (keyof StockAccess)[]) => isExecutive || grants.every(grant => access?.[grant])
  const hasCosts = can("view", "cost_view")
  const canReceive = can("view", "cost_view", "receive")
  return {
    groups: [
      { label: "", items: [{ href: "/dashboard", label: homeLabel[role], icon: isExecutive ? "overview" as const : "home" as const }, ...(isExecutive ? [REPORTS] : [])] },
      { label: "งานขาย", items: isExecutive ? SELL : [...SELL, LEAD_REPORT] },
      { label: "ก่อสร้าง", items: can("view") ? [SITES, ...(hasCosts ? [COSTS] : []), ...(canReceive ? [BILLS] : []), STORE, PRODUCTS] : [] },
    ].filter(group => group.items.length > 0),
    settings: { href: "/sales/settings/catalog", label: "ตั้งค่า", icon: "settings", owns: ["/sales/settings", "/stock/settings", "/stock/opening"] },
    jobs: [...(canReceive ? [NEW_BILL, NEW_COST] : []), ...(can("view", "issue") ? [ISSUE] : [])],
  }
}

export const navItems = (nav: Nav): NavItem[] => [...nav.groups.flatMap(group => group.items), nav.settings]

// The item whose href or owned path is the longest one that equals the path or is a parent segment of it.
export function activeHref(pathname: string, items: NavItem[]): string | undefined {
  return items
    .flatMap(({ href, owns = [] }) => [href, ...owns].map(path => ({ href, path })))
    .filter(({ path }) => pathname === path || pathname.startsWith(`${path}/`))
    .sort((a, b) => b.path.length - a.path.length)[0]?.href
}
