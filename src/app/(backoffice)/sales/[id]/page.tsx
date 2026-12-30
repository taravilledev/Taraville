import { Suspense } from "react";
import { redirect } from "next/navigation";
import { z } from "zod";
import { salesCase } from "@/lib/sales/queries";
import { loadCaseData } from "@/lib/sales/case-loader";
import { caseTabs, resolveCaseTab, stageTabs } from "@/lib/sales/case-navigation";
import { type CaseTab } from "@/lib/sales/case-progress";
import { availableTasks, findTask, isContractOpen, taskLabels, type TaskName } from "@/lib/sales/tasks";
import { taskContext } from "@/lib/sales/task-context";
import { documentLibrary } from "@/lib/sales/document-library";
import { AppShell } from "@/app/(backoffice)/walkin/app-shell";
import { PageSkeleton } from "@/app/(backoffice)/walkin/page-skeleton";
import { CaseHeader } from "./case-header";
import { CaseDocuments } from "./case-documents";
import { CaseSide } from "./case-side";
import { cancelProjectOpener, manageItems } from "./manage-menu";
import { MovedCard } from "./moved-card";
import { BkpAgreementSection } from "./bkp-workflow";
import { collectionPoints, taskTab } from "@/lib/sales/collection-points";
import { designOwed } from "@/lib/sales/finance-collection";
import { StageBar } from "./stage-bar";
import { StageNextStep } from "./stage-next-step";
import { stageNotes } from "./stage-notes";
import { HouseBriefPanel } from "./house-brief-panel";
import { DesignBillingPanel } from "./design-billing-panel";
import { OverviewSection } from "./summary-sections";
import { TaravilleMoney } from "./taraville-money";
import { TaravilleStage } from "./taraville-stage";
import { BkpHandoverSection } from "./bkp-handover-section";
import { BkpMoneySection } from "./bkp-money-section";
import { TaskView } from "./tasks/task-view";
import { savedDocumentId } from "./tasks/saved-document";
import { usesFocusedTaskHeader } from "./tasks/task-header";
import { DetailColumns } from "@/components/detail-columns";
import { noticeClass } from "@/components/notice";
import { FixNotice } from "@/components/fix-notice";
import { cancellableProject, CancelProjectDialog } from "@/app/(backoffice)/walkin/cancel-project-section";
import { guidance } from "@/lib/errors/error-map";
import { savedDocumentSchema } from "@/lib/sales/financial-models";
import { settlementPayloadSchema } from "../documents/[id]/settlement-paper";
import { missingContractPrerequisite } from "@/lib/sales/contract-template";

export const metadata = { title: "ข้อมูลงานและรายการขาย · Taraville Group", robots: { index: false, follow: false } };
type Props = { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };
const drawerTasks: Partial<Record<TaskName, { tab: CaseTab; name: string }>> = { "accept-quotation": { tab: "quotation", name: "accept" },
  "sign-contract": { tab: "contract", name: "sign" }, "unlock-contract": { tab: "contract", name: "unlock" },
  "confirm-payment": { tab: "money", name: "confirm-payment" }, "withdraw-payment": { tab: "money", name: "withdraw-payment" }, acceptance: { tab: "money", name: "acceptance" },
  "request-refund": { tab: "money", name: "request-refund" }, "decide-refund": { tab: "money", name: "decide-refund" }, "pay-refund": { tab: "money", name: "pay-refund" } };
const one = (value: string | string[] | undefined) => typeof value === "string" ? value : undefined;

export default function CasePage(props: Props) { return <Suspense fallback={<PageSkeleton />}><CaseDetail {...props} /></Suspense>; }
async function CaseDetail({ params, searchParams }: Props) {
  const { id } = await params;
  const query = await searchParams;
  const { staff, sale, supabase } = await salesCase(id);
  const { work, finance, agreement, closeout, reservation, refunds, summary, step, progress, stoppedAt, money, house, waitingSince } = await loadCaseData(supabase, sale);
  const assignments = sale.can_assign ? await supabase.from("staff").select("id,full_name").eq("is_active", true).in("role", ["sale", "executive"]).order("full_name") : { data: [], error: null };
  if (assignments.error) throw new Error("โหลดผู้รับผิดชอบไม่ได้ กรุณาลองใหม่");
  const owners = z.object({ id: z.uuid(), full_name: z.string() }).array().parse(assignments.data);
  const context = taskContext({ sale, finance, agreement, refunds, staffId: staff.id, closeout, reservation, work });
  const tasks = availableTasks(context);
  const name = one(query.task);
  // A change made from a contract can put it back behind a new summary or reservation; it stays open to redo them there (ADR 0093, 0096).
  const redoing = !reservation?.last_summary ? undefined : name === "sign-property-contract" && isContractOpen(context) ? name
    : name === "reserve" && !context.hasBookingContract && !reservation.is_taken && tasks.some(item => item.name === "edit-case") ? name : undefined;
  const task = name ? findTask(tasks, name, one(query.row)) ?? (redoing ? { name: redoing, label: taskLabels[redoing], group: "main" as const } : undefined) : undefined;
  // A stale or no-longer-allowed task link returns to the summary with the reason.
  if (name && !task) redirect(`/sales/${sale.id}?notice=task`);
  // On BKP these short forms live in a drawer on their stage tab; the next-step card and old links land there.
  const drawer = task && drawerTasks[task.name];
  if (drawer && sale.brand === "BAAN_KUNAPAP" && sale.can_finance) redirect(`/sales/${sale.id}?tab=${drawer.tab}&drawer=${drawer.name}${task.row ? `-${task.row}` : ""}`);

  const isBkp = sale.brand === "BAAN_KUNAPAP";
  const isExecutive = staff.role === "executive";
  const hasBkpWorkspace = isBkp && sale.can_finance;
  const hasStageBar = sale.can_finance && !!finance && !!agreement;
  const stages = stageTabs[sale.brand];
  const tabs: readonly CaseTab[] = sale.can_finance ? caseTabs[sale.brand] : ["overview"];
  // The project opens on the tab of the stage in progress, or the one it was closed at; a task page highlights the stage it belongs to.
  const stageTab = progress ? stages[progress.complete ? stages.length - 1 : progress.current] : stoppedAt !== null ? stages[stoppedAt] : "overview";
  const tab = resolveCaseTab(tabs, one(query.tab) ?? (sale.can_finance ? stageTab : undefined), one(query.flow));
  const data = { sale, finance, agreement, refunds, closeout, tasks, work, summary, reservation };
  const houseBrief = <HouseBriefPanel sale={sale} task={task} tab={tab} />;
  let contractTemplate: { contract_text: string; contract_text_approved?: boolean; contractor_name?: string; contractor_address?: string; is_synthetic?: boolean } | undefined;
  const isContractTask = !!task && ["prepare-contract", "edit-contract", "lock-contract"].includes(task.name);
  // The header notice and the contract tab's blockers only need the template while a draft can still be locked; a failed read there just hides them.
  const hasContractDraft = !task && tab === "contract" && !!agreement?.documents.some(doc => doc.kind === "contract" && doc.state === "draft");
  if (isContractTask || (hasBkpWorkspace && (sale.status === "draft" || hasContractDraft))) {
    const template = await supabase.rpc("sales_contract_template", { p_case_id: sale.id });
    if (template.error && isContractTask) throw new Error("โหลดแม่แบบสัญญาไม่ได้ กรุณาลองใหม่");
    const parsed = z.object({ contract_text: z.string(), contract_text_approved: z.boolean().optional(),
      contractor_name: z.string().optional(), contractor_address: z.string().optional(), is_synthetic: z.boolean().optional() }).safeParse(template.data);
    if (parsed.success) contractTemplate = parsed.data;
    else if (isContractTask) throw new Error("โหลดแม่แบบสัญญาไม่ได้ กรุณาลองใหม่");
  }
  // Without the document a correction has nothing to show, and the transfer-day amounts would start blank instead of from the ones in force.
  const savedId = task && savedDocumentId(task, { finance, agreement, reservation });
  const savedRead = savedId ? await supabase.rpc("sales_document_detail", { p_document_id: savedId }) : null;
  if (savedRead?.error) throw new Error("โหลดเอกสารเดิมไม่ได้ กรุณาลองใหม่");
  const saved = savedRead ? savedDocumentSchema.parse(savedRead.data) : undefined;
  const settlement = saved?.kind === "settlement" ? settlementPayloadSchema.parse(saved.payload) : undefined;
  const missingPrerequisite = hasBkpWorkspace && sale.status === "draft" ? missingContractPrerequisite(contractTemplate) : null;
  const isFocusedTask = !!task && usesFocusedTaskHeader(task.name, isBkp);
  const isShowingNextStep = task && step?.task === task.name && step.row === task.row;
  const cancelProject = isExecutive && isBkp && !task ? await cancellableProject(supabase, sale) : undefined;
  const navigation = hasStageBar ? <>
    <StageNextStep caseId={sale.id} brand={sale.brand} step={isShowingNextStep ? null : step} waitingSince={waitingSince} isExecutive={isExecutive} />
    <StageBar caseId={sale.id} brand={sale.brand} current={progress ? progress.complete ? stages.length : progress.current : stoppedAt ?? -1} isStopped={stoppedAt !== null} isDesignOwed={!!designOwed(sale.status, finance, agreement)} selected={task ? taskTab(task, sale, agreement.instalments) : tab}
      notes={stageNotes(sale.brand, finance, agreement)} documentCount={documentLibrary(finance, agreement, sale.brand).length} waiting={collectionPoints(data).reduce((count, point) => count + point.invoices.length, 0)} isHandedOver={!!sale.handover_date} />
  </> : null;
  const taskView = task && <TaskView task={task} context={task.name === "design" ? houseBrief : undefined}
    data={{ sale, finance, agreement, staffId: staff.id, isExecutive, reservation, refunds, owners, contractTemplate, work, saved, settlement, tasks,
      canMergeDown: !!findTask(tasks, "merge-down-payments", undefined) }} />;
  if (isFocusedTask) return <AppShell staff={staff} wide isDocument>{taskView}</AppShell>;
  return <AppShell staff={staff} wide><div className="grid gap-5">
    <CaseHeader sale={sale} house={house} menu={manageItems(sale, tasks, cancelProject)} showProgress={!isBkp && !hasStageBar} navigation={navigation} />
    {cancelProject && <CancelProjectDialog sale={sale} project={cancelProject} openerId={cancelProjectOpener} />}
    {missingPrerequisite && <FixNotice {...guidance(missingPrerequisite, { brand: sale.brand, isExecutive })} />}
    {one(query.notice) === "task" && <p className={noticeClass} role="status">งานที่เปิดไม่ได้แล้ว เพราะสถานะหรือสิทธิ์เปลี่ยน กรุณาเลือกจากหน้านี้ใหม่</p>}
    <DetailColumns side={<CaseSide supabase={supabase} sale={sale} money={money} summary={summary} house={house} reservation={reservation} />}>
      {taskView ?? <>
        {!isBkp && (tab === "documents" || tab === "money") && <MovedCard caseId={sale.id} />}
        {tab === "overview" ? <OverviewSection data={data} houseBrief={houseBrief} />
          : tab === "documents" ? <CaseDocuments data={data} />
          : !isBkp ? tab === "money" ? <TaravilleMoney data={data} /> : <TaravilleStage data={data} tab={tab} />
          : tab === "design" ? finance && agreement && <DesignBillingPanel sale={sale} finance={finance} agreement={agreement} tasks={tasks} />
          : tab === "money" ? <BkpMoneySection data={data} staffId={staff.id} isExecutive={isExecutive} />
          : tab === "handover" ? <BkpHandoverSection data={data} />
          : (tab === "quotation" || tab === "contract") && <BkpAgreementSection data={data} tab={tab} contractTemplate={contractTemplate} isExecutive={isExecutive} />}
      </>}
    </DetailColumns>
  </div></AppShell>;
}
