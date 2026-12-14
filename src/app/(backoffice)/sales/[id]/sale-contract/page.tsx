import { Suspense } from "react";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireStaff } from "@/lib/supabase/staff";
import { customerSnapshotSchema } from "@/lib/sales/models";
import { PageSkeleton } from "@/app/(backoffice)/walkin/page-skeleton";
import { summaryPayloadSchema } from "../../documents/[id]/booking-summary-paper";
import { propertySchema } from "../../documents/[id]/contract-parts";
import { instalmentsFromSummary, SaleContractPaper } from "../../documents/[id]/sale-contract-paper";
import { DocumentBar } from "../../documents/[id]/document-chrome";
import styles from "../../documents/[id]/document.module.css";

export const metadata = { title: "พิมพ์สัญญาจะซื้อจะขาย · Taraville Group", robots: { index: false, follow: false } };
type Props = { params: Promise<{ id: string }> };

// What the sale contract will say if signed now, printed for signing before it is recorded (ADR 0089 decision 1).
const previewSchema = z.object({ document_date: z.iso.date(), summary: summaryPayloadSchema, property: propertySchema.nullable(),
  customer_snapshot: customerSnapshotSchema, contract_text: z.string(),
  issuer: z.object({ legal_name: z.string(), address: z.string(), tax_id: z.string(), signer_name: z.string() }) });

export default function SaleContractPreviewPage(props: Props) { return <Suspense fallback={<PageSkeleton layout="bare" />}><Preview {...props} /></Suspense>; }
async function Preview({ params }: Props) {
  const { id } = await params; const { supabase } = await requireStaff();
  if (!z.uuid().safeParse(id).success) notFound();
  const result = await supabase.rpc("sales_property_contract_preview", { p_case_id: id });
  if (result.error?.code === "42501" || result.error?.code === "22023") notFound();
  if (result.error) throw new Error("โหลดสัญญาไม่ได้ กรุณาลองใหม่");
  const preview = previewSchema.parse(result.data);
  return <main className={styles.page}>
    <DocumentBar back={{ href: `/sales/${id}`, label: "งาน/รายการขาย" }} />
    <SaleContractPaper summary={preview.summary} property={preview.property} customer={preview.customer_snapshot} issuer={preview.issuer}
      contractText={preview.contract_text} instalments={instalmentsFromSummary(preview.summary)} number={null} documentDate={preview.document_date} />
  </main>;
}
