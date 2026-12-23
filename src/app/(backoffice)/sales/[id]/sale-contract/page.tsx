import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { requireStaff } from "@/lib/supabase/staff";
import { PageSkeleton } from "@/app/(backoffice)/walkin/page-skeleton";
import { ContractFormPaper } from "../../documents/[id]/contract-form-paper";
import { readPropertyContract } from "../../documents/[id]/property-contract";
import { DocumentBar } from "../../documents/[id]/document-chrome";
import styles from "../../documents/[id]/document.module.css";

export const metadata = { title: "พิมพ์สัญญาจะซื้อจะขาย · Taraville Group", robots: { index: false, follow: false } };
type Props = { params: Promise<{ id: string }> };

export default function SaleContractPreviewPage(props: Props) { return <Suspense fallback={<PageSkeleton layout="bare" />}><Preview {...props} /></Suspense>; }
async function Preview({ params }: Props) {
  const { id } = await params; const { supabase } = await requireStaff();
  if (!z.uuid().safeParse(id).success) notFound();
  const result = await supabase.rpc("sales_property_contract_preview", { p_case_id: id });
  if (result.error?.code === "42501" || result.error?.code === "22023") notFound();
  if (result.error) throw new Error("โหลดสัญญาไม่ได้ กรุณาลองใหม่");
  const { facts, values, needs } = readPropertyContract(result.data);
  if (needs) redirect(`/sales/${id}?task=sign-property-contract`); // the figures no longer match the reservation, so there is nothing to print yet
  return <main className={styles.page}>
    <DocumentBar back={{ href: `/sales/${id}`, label: "งาน/รายการขาย" }} />
    <ContractFormPaper facts={facts} values={values} />
  </main>;
}
