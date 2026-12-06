import type { StockAccess } from "@/lib/stock/access"

export type NavIcon = "home" | "overview" | "walkin" | "leads" | "projects" | "finance" | "report" | "settings" | "stock" | "onhand" | "catalog"
// children: sub-links the sidebar shows only while the path is under the item.
export type NavItem = { href: string; label: string; icon: NavIcon; children?: { href: string; label: string }[] }

const EXECUTIVE: NavItem[] = [
  { href: "/dashboard", label: "ภาพรวม", icon: "overview" },
  { href: "/walkin", label: "รับลูกค้า", icon: "walkin" },
  { href: "/leads", label: "ลูกค้า (Lead)", icon: "leads" },
  { href: "/sales", label: "โครงการ", icon: "projects" },
  { href: "/summary", label: "การเงินบ้านคุณภาพ", icon: "finance" },
  { href: "/leads/report", label: "รายงาน Lead", icon: "report" },
  { href: "/sales/settings", label: "ตั้งค่า", icon: "settings" },
]

const FIELD: NavItem[] = [
  { href: "/dashboard", label: "หน้าหลัก", icon: "home" },
  { href: "/walkin", label: "รับลูกค้า", icon: "walkin" },
  { href: "/leads", label: "ลูกค้า (Lead)", icon: "leads" },
  { href: "/sales", label: "โครงการ", icon: "projects" },
  { href: "/leads/report", label: "รายงาน Lead", icon: "report" },
]

const STOCK_LINKS = [{ href: "/stock/on-hand", label: "ยอดคงเหลือ" }, { href: "/stock/projects", label: "โครงการ" }, { href: "/stock/catalog", label: "ข้อมูลหลัก" }]
const STOCK_GROUP: NavItem = { href: "/stock", label: "สต็อก", icon: "stock", children: STOCK_LINKS }

// ADR 0068 Decision 4: the staff role is Stock-only in the MVP, so the Stock links are its whole menu.
const STOCK: NavItem[] = [
  { href: "/stock", label: "สต็อก", icon: "stock" },
  { href: "/stock/on-hand", label: "ยอดคงเหลือ", icon: "onhand" },
  { href: "/stock/projects", label: "โครงการ", icon: "projects" },
  { href: "/stock/catalog", label: "ข้อมูลหลัก", icon: "catalog" },
]

const SALE: NavItem[] = [...FIELD, { href: "/sales/settings", label: "ตั้งค่า", icon: "settings" }]

// ตั้งค่า is the last item of both lists; สต็อก goes just before it.
const withStock = (items: NavItem[]) => [...items.slice(0, -1), STOCK_GROUP, ...items.slice(-1)]

// ตั้งค่า shows for executives and sales (catalog editors and read-only viewers, flow-to-be §3.9); the settings page
// itself decides which tabs a sale may open, so the sidebar needs no extra query. An Executive always has Stock; a sale
// user gets it only with the view grant, which the caller reads once from stock_access.
export function navItems(role: "sale" | "executive" | "staff", access?: StockAccess | null): NavItem[] {
  return role === "executive" ? withStock(EXECUTIVE) : role === "sale" ? (access?.view ? withStock(SALE) : SALE) : STOCK
}

// Longest href that equals the path or is a parent segment of it.
export function activeHref<T extends { href: string }>(pathname: string, items: T[]): string | undefined {
  return items
    .filter(({ href }) => pathname === href || pathname.startsWith(`${href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href
}
