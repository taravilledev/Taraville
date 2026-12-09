import "server-only";
import { requireStockStaff } from "@/lib/supabase/staff";
import type { StockAccess } from "@/lib/stock/access";
import { stockCatalog } from "@/lib/stock/catalog";
import { projectLabel, stockProjects } from "@/lib/stock/projects";
import { openingState } from "@/lib/stock/opening";
import type { Bill } from "@/lib/stock/bills";
import { satangToBaht } from "@/lib/stock/opening-input";
import { formatUnitPrice } from "@/lib/stock/unit-price";
import type { EditorBill, EditorSetup } from "./bill-editor";

type Session = Awaited<ReturnType<typeof requireStockStaff>>;

/** Bill pages need receive and cost_view (plan B5a); view-only users see the notice instead. */
export const canUseBills = (access: StockAccess | null) => Boolean(access?.view && access.receive && access.cost_view);

export async function editorSetup(session: Session, access: StockAccess): Promise<EditorSetup> {
  const { supabase } = session;
  const [catalog, projects, opening] = await Promise.all([
    stockCatalog(supabase),
    access.issue ? stockProjects(supabase, { includeCancelled: access.is_executive }) : Promise.resolve([]),
    access.is_executive ? openingState(supabase) : Promise.resolve(null),
  ]);
  const units = new Map((catalog?.units ?? []).map(unit => [unit.id, unit.label]));
  const settings = opening?.settings;
  return {
    suppliers: (catalog?.suppliers ?? []).filter(item => item.is_active).map(item => ({ id: item.id, name: item.name })),
    products: (catalog?.products ?? []).filter(item => item.is_active).map(item => ({ id: item.id, name: item.name, unit: units.get(item.unit_id) ?? "", decimals: item.qty_decimals })),
    categories: (catalog?.expense_categories ?? []).filter(item => item.is_active).map(item => ({ id: item.id, label: item.label })),
    projects: (projects ?? []).map(project => ({ id: project.id, label: projectLabel(project), cancelled: project.status === "cancelled",
      plots: project.plots.filter(plot => plot.is_active).map(plot => ({ id: plot.id, name: plot.name })) })),
    canIssue: access.issue, isExecutive: access.is_executive, cutoverDate: null, rateBp: settings?.vat_rate_bp ?? 700,
  };
}

/** The editor's initial state from a stored bill. Unit prices come back as baht text, discounts as baht. */
export function editorBill(bill: Bill): EditorBill {
  return {
    id: bill.id,
    header: { supplierId: bill.supplier_id ?? "", billNo: bill.supplier_bill_no ?? "", billDate: bill.bill_date ?? "",
      vatMode: bill.vat_mode ?? "", invoiceVat: bill.invoice_vat_cents ? satangToBaht(bill.invoice_vat_cents) : "" },
    lines: bill.lines.map(line => ({
      kind: line.kind, productId: line.product_id ?? "", categoryId: line.expense_category_id ?? "",
      quantity: line.quantity === null ? "" : line.qty_decimals === null ? String(Number(line.quantity)) : Number(line.quantity).toFixed(line.qty_decimals),
      price: line.unit_price_centi ? formatUnitPrice(line.unit_price_centi) : "", discount: line.discount_cents ? satangToBaht(line.discount_cents) : "",
      projectId: line.project_id ?? "", plotId: line.plot_id ?? "", lineId: line.id, label: line.product_name ?? line.expense_category_label ?? "ส่วนลด",
    })),
    totals: bill.totals ? { pre: bill.totals.pre_vat_cents, computedVat: bill.totals.computed_vat_cents, invoiceVat: bill.totals.invoice_vat_cents,
      difference: bill.totals.difference_cents, total: bill.totals.total_cents } : null,
  };
}
