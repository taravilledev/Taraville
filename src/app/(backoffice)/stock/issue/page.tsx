import { Suspense } from "react";
import Link from "next/link";
import { randomUUID } from "node:crypto";
import { requireStockStaff } from "@/lib/supabase/staff";
import { stockAccess } from "@/lib/stock/access";
import { stockCatalog } from "@/lib/stock/catalog";
import { stockOpenLots } from "@/lib/stock/issue";
import { projectLabel, stockProjects } from "@/lib/stock/projects";
import { PageSkeleton } from "@/app/(backoffice)/walkin/page-skeleton";
import { AppShell } from "@/app/(backoffice)/walkin/app-shell";
import { ForbiddenNotice } from "@/components/forbidden-notice";
import { pageHeaderClass } from "@/components/page-header";
import { Panel } from "@/components/panel";
import { noticeClass } from "@/components/notice";
import { textActionClass } from "@/components/action-link-styles";
import { issueStock } from "./actions";
import { IssueEditor } from "./issue-editor";

export const metadata = { title: "เบิกสินค้า · สต็อก · Taraville Group", robots: { index: false, follow: false } };
export default function IssuePage({ searchParams }: { searchParams: Promise<{ product?: string }> }) {
  return <Suspense fallback={<PageSkeleton />}><Issue searchParams={searchParams} /></Suspense>;
}

async function Issue({ searchParams }: { searchParams: Promise<{ product?: string }> }) {
  const { product } = await searchParams;
  const { supabase, staff } = await requireStockStaff();
  const access = await stockAccess(supabase);
  if (!access?.view || !access.issue) return <AppShell staff={staff}>
    <ForbiddenNotice need="เบิกสินค้าได้เฉพาะผู้ที่ได้รับสิทธิ์ “เบิกสินค้า”" ask="ขอให้ผู้บริหารตั้งสิทธิ์ให้ · ระหว่างนี้ดูยอดคงเหลือได้" backHref="/stock/on-hand" backLabel="ไปที่ยอดคงเหลือ" />
  </AppShell>;
  const [catalog, projects, lots] = await Promise.all([stockCatalog(supabase), stockProjects(supabase), stockOpenLots(supabase, null)]);
  const units = new Map((catalog?.units ?? []).map(unit => [unit.id, unit.label]));
  // Only products with stock can be issued (#85); ADR 0071: that includes an inactive product until it runs out.
  const stocked = new Set((lots ?? []).map(lot => lot.product_id));
  // Nothing in the warehouse (always so before the opening count is confirmed): say why instead of a form that can only fail.
  if (lots && lots.length === 0) return <AppShell staff={staff}>
    <Link className={textActionClass} href="/stock" prefetch={false}>← สต็อก</Link>
    <Panel className="mt-4"><h1>เบิกสินค้า</h1>
      <p className={noticeClass}>ยังเบิกสินค้าไม่ได้ · ยังไม่มีของในคลัง ของจะเข้าคลังหลังผู้บริหารยืนยันยอดยกมาหรือยืนยันบิลซื้อ</p></Panel>
  </AppShell>;
  return <AppShell staff={staff}>
    <Link className={textActionClass} href="/stock" prefetch={false}>← สต็อก</Link>
    <div className={`${pageHeaderClass} mt-2`}><div><h1>เบิกสินค้า</h1><p>เบิกของจากคลังไปโครงการ · ระบบตัดจากล็อตที่เก่าที่สุดก่อน</p></div></div>
    <Panel className="mt-6">
      <IssueEditor
        projects={(projects ?? []).filter(item => item.status === "active").map(item => ({ id: item.id, label: projectLabel(item),
          plots: item.plots.filter(plot => plot.is_active).map(plot => ({ id: plot.id, name: plot.name })) }))}
        products={(catalog?.products ?? []).filter(item => stocked.has(item.id)).map(item => ({ id: item.id, name: item.is_active ? item.name : `${item.name} (ปิดแล้ว)`, unit: units.get(item.unit_id) ?? "", decimals: item.qty_decimals }))}
        lots={(lots ?? []).map(lot => ({ id: lot.id, productId: lot.product_id, doc: lot.doc_number, fifoAt: lot.fifo_at, open: lot.open_qty, unitCostCents: lot.unit_cost_pre_vat_cents }))}
        showCost={access.cost_view} initialProductId={product ?? ""} action={issueStock.bind(null, { requestId: randomUUID() })} />
    </Panel>
  </AppShell>;
}
