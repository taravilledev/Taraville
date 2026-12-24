"use client";

import { useEffect, useId, useState, type ComponentProps, type ComponentType, type ReactElement, type ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useFormStatus } from "react-dom";
import { BriefcaseBusiness, ChartColumn, ChevronDown, Coins, HardHat, House, Inbox, LayoutDashboard, Lock, LogOut, Menu, Package, PackageMinus, ShoppingCart, SlidersHorizontal, Tags, UserPlus, Users, Wallet } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { logout } from "@/app/(backoffice)/login/actions";
import { activeHref, navItems, type Nav, type NavIcon, type NavItem } from "@/lib/nav";
import type { Staff } from "@/lib/walkin/models";
import { roleWithTitle } from "@/lib/staff-labels";

const ICONS: Record<NavIcon, ComponentType<{ size?: number; "aria-hidden"?: boolean }>> = {
  home: House, overview: LayoutDashboard, finance: Wallet, enquiries: Inbox, leads: Users, projects: BriefcaseBusiness, report: ChartColumn,
  sites: HardHat, costs: Coins, bills: ShoppingCart, store: Package, products: Tags, issue: PackageMinus, settings: SlidersHorizontal,
};
// Three widths, one markup: the full sidebar (≥1180px), a rail with short names under the icons (768–1179px) and the phone sheet (<768px).
// `max-[1180px]:md:` is the rail.
const ROW = "flex min-h-(--tap-min) shrink-0 items-center gap-3 rounded-sm px-3 text-sm text-muted-foreground no-underline hover:bg-muted";
const RAIL_ROW = "max-[1180px]:md:min-h-12 max-[1180px]:md:flex-col max-[1180px]:md:justify-center max-[1180px]:md:gap-0.5 max-[1180px]:md:px-0.5 max-[1180px]:md:text-xs";
const NOT_ON_RAIL = "max-[1180px]:md:hidden";
const ACTIVE = "bg-primary-tint font-semibold text-primary";

function GroupMark() {
  return <Link href="/dashboard" prefetch={false} aria-label="Taraville Group กลับหน้าแรก" className="flex min-h-(--tap-min) shrink-0 items-center gap-3 px-3 text-foreground no-underline max-[1180px]:justify-center max-[1180px]:px-0">
    <Image src="/brand/tpc-logo.png" alt="" width={240} height={132} className="h-8 w-auto shrink-0" priority />
    <span className={`flex flex-col leading-[1.25] ${NOT_ON_RAIL}`}><strong className="text-sm [font-family:var(--font-utility)]">Taraville Group</strong><small className="text-xs text-muted-foreground">บ้านคุณภาพ · ธาราวิลล์</small></span>
  </Link>;
}

function Count({ value, className }: { value: number; className: string }) {
  if (value <= 0) return null;
  return <span className={`min-w-5 rounded-full bg-primary px-1.5 text-center text-xs font-bold text-primary-foreground ${className}`}><span className="sr-only">ใหม่ </span>{value > 99 ? "99+" : value}</span>;
}

function MenuLink({ item, isActive, count }: { item: NavItem; isActive: boolean; count: number }) {
  const Icon = ICONS[item.icon];
  return <Link href={item.href} prefetch={false} aria-current={isActive ? "page" : undefined} className={`${ROW} ${RAIL_ROW} relative ${isActive ? ACTIVE : ""}`}>
    <Icon size={20} aria-hidden />
    <span className={item.short ? NOT_ON_RAIL : undefined}>{item.label}</span>
    {item.short && <span className="hidden max-[1180px]:md:inline">{item.short}</span>}
    <Count value={count} className="ml-auto max-[1180px]:md:absolute max-[1180px]:md:top-0.5 max-[1180px]:md:right-2" />
  </Link>;
}

type MenuProps = { nav: Nav; active: string | undefined; badges: Record<string, number> };

function MenuList({ nav, active, badges }: MenuProps) {
  const id = useId();
  const link = (item: NavItem) => <MenuLink key={item.href} item={item} isActive={item.href === active} count={badges[item.href] ?? 0} />;
  return <nav aria-label="เมนูหลัก" className="flex flex-1 flex-col gap-4 max-[1180px]:md:gap-0">
    {nav.groups.map(({ label, items }) => <div key={label} role={label ? "group" : undefined} aria-labelledby={label ? `${id}-${label}` : undefined}
      className="flex flex-col gap-0.5 max-[1180px]:md:border-t max-[1180px]:md:py-2">
      {label && <div id={`${id}-${label}`} className={`px-3 pb-1 text-xs font-semibold ${NOT_ON_RAIL} ${items.some(item => item.href === active) ? "text-primary" : "text-muted-foreground"}`}>{label}</div>}
      {items.map(link)}
    </div>)}
    <div className="mt-auto flex flex-col border-t pt-2">{link(nav.settings)}</div>
  </nav>;
}

// A small list that opens beside its button and closes when one of its links is pressed.
function MenuPopover({ label, trigger, children, className, ...place }: { label: string; trigger: ReactElement; children: ReactNode; className: string }
  & Pick<ComponentProps<typeof PopoverContent>, "side" | "align">) {
  const [isOpen, setIsOpen] = useState(false);
  return <Popover open={isOpen} onOpenChange={setIsOpen}>
    <PopoverTrigger asChild>{trigger}</PopoverTrigger>
    <PopoverContent aria-label={label} className={`flex flex-col p-1.5 ${className}`} {...place}
      onClick={event => { if (event.target instanceof Element && event.target.closest("a")) setIsOpen(false); }}>{children}</PopoverContent>
  </Popover>;
}

// รับลูกค้า is the main job; the arrow beside it opens the other things people record. The rail has no room for the arrow.
function WalkinButton({ jobs }: { jobs: NavItem[] }) {
  const hasJobs = jobs.length > 0;
  return <div className="flex shrink-0 px-1 max-[1180px]:px-0">
    <Link href="/walkin" prefetch={false} className={`${buttonVariants()} flex-1 max-[1180px]:h-15 max-[1180px]:flex-col max-[1180px]:gap-0.5 max-[1180px]:px-0 max-[1180px]:text-xs ${hasJobs ? "min-[1180px]:rounded-r-none" : ""}`}>
      <UserPlus size={18} aria-hidden /><span>รับลูกค้า</span></Link>
    {hasJobs && <MenuPopover label="บันทึกงานอื่น" align="end" className="w-58"
      trigger={<button type="button" aria-label="บันทึกงานอื่น" title="บันทึกงานอื่น" className={`${buttonVariants({ size: "icon" })} rounded-l-none border-l border-l-primary-foreground/30 max-[1180px]:hidden`}><ChevronDown size={18} aria-hidden /></button>}>
      {jobs.map(({ href, label, icon }) => { const Icon = ICONS[icon]; return <Link key={href} href={href} prefetch={false} className={ROW}><Icon size={18} aria-hidden />{label}</Link>; })}
    </MenuPopover>}
  </div>;
}

function Person({ staff, className = "" }: { staff: Staff; className?: string }) {
  return <>
    <span className="grid size-9 shrink-0 place-items-center rounded-full bg-muted text-md/[normal] font-bold text-primary [font-family:var(--font-utility)]" aria-hidden="true">{Array.from(staff.full_name)[0]?.toUpperCase()}</span>
    <span className={`flex min-w-0 flex-col text-left leading-[1.35] ${className}`}><strong className="truncate text-sm text-foreground">{staff.full_name}</strong><small className="text-xs text-muted-foreground">{roleWithTitle(staff.role, staff.job_title)}</small></span>
  </>;
}

function AccountActions() {
  return <>
    <Link href="/account/password" prefetch={false} className={ROW}><Lock size={18} aria-hidden />เปลี่ยนรหัสผ่าน</Link>
    <form action={logout}><LogoutButton /></form>
  </>;
}

function LogoutButton() {
  const { pending } = useFormStatus();
  return <button disabled={pending} className={`${ROW} w-full cursor-pointer border-0 bg-transparent [font:inherit]`}><LogOut size={18} aria-hidden />{pending ? "กำลังออกจากระบบ…" : "ออกจากระบบ"}</button>;
}

const ASIDE = "sticky top-0 hidden h-dvh w-24 shrink-0 flex-col gap-3 overflow-y-auto border-r bg-card p-2 pb-0 md:flex min-[1180px]:w-62 print:hidden";
const BAR_ITEM = "relative flex h-14 flex-col items-center justify-center gap-0.5 rounded-md text-xs no-underline";
const BAR_LINKS = [
  { href: "/dashboard", label: "หน้าแรก", Icon: House }, { href: "/leads", label: "ลูกค้า", Icon: Users },
  { href: "/walkin", label: "รับลูกค้า", Icon: UserPlus }, { href: "/sales", label: "โครงการ", Icon: BriefcaseBusiness },
];

/** The phone's bottom bar. Its height is --bar-h, so page content and sticky footers stay clear of it (AppShell sets it). */
function PhoneBar({ active, children }: { active?: string; children: ReactNode }) {
  return <nav aria-label="เมนูลัด" className="fixed inset-x-0 bottom-0 z-10 grid h-(--bar-h) grid-cols-5 items-center gap-0.5 border-t bg-card px-1.5 pb-[env(safe-area-inset-bottom)] md:hidden print:hidden">
    {BAR_LINKS.map(({ href, label, Icon }) => <Link key={href} href={href} prefetch={false} aria-current={href === active ? "page" : undefined}
      className={`${BAR_ITEM} ${href === "/walkin" ? "bg-primary font-semibold text-primary-foreground" : href === active ? ACTIVE : "text-muted-foreground"}`}><Icon size={22} aria-hidden />{label}</Link>)}
    {children}
  </nav>;
}

// Shown while a page streams in, so the loading frame already has the sidebar layout of the page that follows.
export function SidebarSkeleton() {
  return <>
    <aside className={ASIDE}>
      <GroupMark />
      {[0, 1, 2, 3, 4].map(row => <span key={row} className="mx-2 h-6 rounded-sm bg-muted" />)}
    </aside>
    <PhoneBar><span className={`${BAR_ITEM} text-muted-foreground`}><Menu size={22} aria-hidden />เมนู</span></PhoneBar>
  </>;
}

// badges: a count by item href (the new website enquiries); an item with no entry shows none.
export function AppSidebar({ nav, staff, badges = {}, hasPhoneBar }: { nav: Nav; staff: Staff; badges?: Record<string, number>; hasPhoneBar: boolean }) {
  const active = activeHref(usePathname(), navItems(nav));
  const isInBar = BAR_LINKS.some(({ href }) => href === active);
  // The sheet is md:hidden but stays modal if the screen widens (phone rotated), which would block the whole page.
  useEffect(() => {
    const wide = window.matchMedia("(min-width: 768px)");
    const close = () => { if (wide.matches) document.querySelector<HTMLDialogElement>("dialog[data-nav-drawer][open]")?.close(); };
    wide.addEventListener("change", close);
    return () => wide.removeEventListener("change", close);
  }, []);
  return <>
    <aside className={ASIDE}>
      <GroupMark />
      <WalkinButton jobs={nav.jobs} />
      <MenuList nav={nav} active={active} badges={badges} />
      <MenuPopover label="บัญชีของฉัน" side="top" align="start" className="w-58"
        trigger={<button type="button" aria-label={`บัญชีของฉัน ${staff.full_name}`} className={`${ROW} sticky bottom-0 min-h-14 cursor-pointer border-0 bg-card [font:inherit] max-[1180px]:justify-center max-[1180px]:px-0`}><Person staff={staff} className={NOT_ON_RAIL} /></button>}>
        <AccountActions />
      </MenuPopover>
    </aside>
    {hasPhoneBar && <Dialog>
      <PhoneBar active={active}>
        <DialogTrigger className={`${BAR_ITEM} cursor-pointer border-0 ${active && !isInBar ? ACTIVE : "bg-transparent text-muted-foreground"}`}><Menu size={22} aria-hidden />เมนู
          <Count value={Object.values(badges).reduce((sum, count) => sum + count, 0)} className="absolute top-0 right-1" /></DialogTrigger>
      </PhoneBar>
      <DialogContent title="เมนู" data-nav-drawer="" className="m-0 h-dvh max-h-dvh w-dvw max-w-none rounded-none border-0 md:hidden"
        // Also closes after a link press on the same route.
        onClick={event => { if (event.target instanceof Element && event.target.closest("a")) event.currentTarget.close(); }}>
        <div className="-m-3 flex flex-col gap-3">
          <MenuList nav={nav} active={active} badges={badges} />
          <div className="border-t pt-2"><div className="flex min-h-14 items-center gap-3 px-3"><Person staff={staff} /></div><div className="grid grid-cols-2"><AccountActions /></div></div>
        </div>
      </DialogContent>
    </Dialog>}
  </>;
}
