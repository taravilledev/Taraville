import { Suspense } from "react";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireStaff } from "@/lib/supabase/staff";
import { savedDocumentSchema } from "@/lib/sales/financial-models";
import { PageSkeleton } from "@/app/(backoffice)/walkin/page-skeleton";
import styles from "./document.module.css";
import { backTarget, DocumentBar, DocumentStatusBar } from "./document-chrome";
import { isTextAddendum, SavedPaper } from "./saved-paper";

export const metadata = { title: "เอกสารการขาย · Taraville Group", robots: { index: false, follow: false } };
type Props = { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };
export default function DocumentPage(props: Props) { return <Suspense fallback={<PageSkeleton layout="bare" />}><Document {...props} /></Suspense>; }
async function Document({ params, searchParams }: Props) {
  const isPreview = (await searchParams).preview === "1";
  const { id } = await params; const { supabase } = await requireStaff();
  if (!z.uuid().safeParse(id).success) notFound();
  const result = await supabase.rpc("sales_document_detail", { p_document_id: id });
  if (result.error?.code === "42501") notFound();
  if (result.error) throw new Error("โหลดเอกสารไม่ได้ กรุณาลองใหม่");
  const doc = savedDocumentSchema.parse(result.data);
  if (!["receipt", "quotation", "contract", "invoice", "refund", "amendment", "closeout", "summary", "booking", "settlement", "billing_note"].includes(doc.kind)) notFound();
  return <main className={styles.page}>
    {!isPreview && <DocumentBar back={backTarget({ caseId: doc.case_id, kind: doc.kind, isBkp: doc.issuer_snapshot.brand === "BAAN_KUNAPAP",
      isDesignInvoice: typeof doc.payload.design_position === "number", isTextAddendum: isTextAddendum(doc) })} />}
    <DocumentStatusBar isSynthetic={z.boolean().parse(doc.payload.is_synthetic)} state={doc.state} cancelReason={doc.cancel_reason} />
    <SavedPaper doc={doc} />
  </main>;
}
