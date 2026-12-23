import type { StockAccess } from "@/lib/stock/access"

export type NavIcon = "home" | "overview" | "walkin" | "enquiries" | "leads" | "projects" | "finance" | "report" | "settings" | "stock" | "costs"
// children: sub-links the sidebar shows only while the path is under the item.
export type NavItem = { href: string; label: string; icon: NavIcon; children?: { href: string; label: string }[] }

const EXECUTIVE: NavItem[] = [
  { href: "/dashboard", label: "ภาพรวม", icon: "overview" },
  { href: "/walkin", label: "รับลูกค้า", icon: "walkin" },
  { href: "/walkin/enquiries", label: "เรื่องจากเว็บไซต์", icon: "enquiries" },
  { href: "/leads", label: "ลูกค้า (Lead)", icon: "leads" },
  { href: "/sales", label: "โครงการ", icon: "projects" },
  { href: "/summary", label: "การเงินบ้านคุณภาพ", icon: "finance" },
  { href: "/leads/report", label: "รายงาน Lead", icon: "report" },
  { href: "/sales/settings", label: "ตั้งค่า", icon: "settings" },
]

const FIELD: NavItem[] = [
  { href: "/dashboard", label: "หน้าหลัก", icon: "home" },
  { href: "/walkin", label: "รับลูกค้า", icon: "walkin" },
  { href: "/walkin/enquiries", label: "เรื่องจากเว็บไซต์", icon: "enquiries" },
  { href: "/leads", label: "ลูกค้า (Lead)", icon: "leads" },
  { href: "/sales", label: "โครงการ", icon: "projects" },
  { href: "/leads/report", label: "รายงาน Lead", icon: "report" },
]

const STOCK_LINKS = [{ href: "/stock/on-hand", label: "ยอดคงเหลือ" }, { href: "/stock/projects", label: "โครงการ" }, { href: "/stock/catalog", label: "ข้อมูลหลัก" }]
const STOCK_GROUP: NavItem = { href: "/stock", label: "สต็อก", icon: "stock", children: STOCK_LINKS }

const COSTS: NavItem = { href: "/costs", label: "ค่าใช้จ่ายก่อสร้าง", icon: "costs" }

const SALE: NavItem[] = [...FIELD, { href: "/sales/settings", label: "ตั้งค่า", icon: "settings" }]

// ตั้งค่า is the last item of both lists; สต็อก and ค่าใช้จ่ายก่อสร้าง go just before it.
const withStock = (items: NavItem[], hasCosts: boolean) => [...items.slice(0, -1), STOCK_GROUP, ...(hasCosts ? [COSTS] : []), ...items.slice(-1)]

// ตั้งค่า shows for executives and sales (catalog editors and read-only viewers, flow-to-be §3.9); the settings page
// itself decides which tabs a sale may open, so the sidebar needs no extra query. An Executive always has Stock; a Staff
// user (stored role "sale", ADR 0080) gets it with the view grant, which is on by default and read once from stock_access.
// ค่าใช้จ่ายก่อสร้าง shows money, so it also needs the cost grant (ADR 0094).
export function navItems(role: "sale" | "executive", access?: StockAccess | null): NavItem[] {
  return role === "executive" ? withStock(EXECUTIVE, true) : access?.view ? withStock(SALE, access.cost_view) : SALE
}

// Longest href that equals the path or is a parent segment of it.
export function activeHref<T extends { href: string }>(pathname: string, items: T[]): string | undefined {
  return items
    .filter(({ href }) => pathname === href || pathname.startsWith(`${href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href
}
