import { Suspense } from "react";
import { redirect } from "next/navigation";
import { PageSkeleton } from "@/app/(backoffice)/walkin/page-skeleton";

/** `/costs/bills/<id>` is the bill dialog over the cost list (`@modal/(.)bills/[id]`). A reload or a shared link opens the bill's own page, which checks who may see it. */
export default function CostBillPage({ params }: { params: Promise<{ id: string }> }) {
  return <Suspense fallback={<PageSkeleton />}><ToBill params={params} /></Suspense>;
}
async function ToBill({ params }: { params: Promise<{ id: string }> }): Promise<never> {
  redirect(`/stock/bills/${encodeURIComponent((await params).id)}`);
}
