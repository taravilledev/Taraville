import { Notice } from "@/components/notice";
import { capabilityLabels } from "@/lib/sales/models";

/** Shown in place of a form the caller's grants do not allow; the RPC would refuse the submit anyway. */
export function ReadOnlyNotice({ grant }: { grant: "stock.product.maintain" | "stock.supplier.maintain" | "stock.project.maintain" }) {
  return <Notice className="mt-6">ดูได้อย่างเดียว · ขอสิทธิ์ “{capabilityLabels[grant]}” จากผู้บริหาร</Notice>;
}
