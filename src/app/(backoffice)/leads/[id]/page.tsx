import { Pencil, Phone } from "lucide-react";
import { textActionClass } from "@/components/action-link-styles";
import { Suspense } from "react";
import Link from "next/link";
import { leadWork } from "@/lib/sales/lead-work";
import { brandLabels } from "@/lib/sales/models";
import { shortDay } from "@/lib/walkin/lead-list";
import { closeInfo, evidenceActors, leadDetail, leadProjects, leadStageGroup, saleOwners } from "@/lib/walkin/queries";
import { closeBlockers, primaryAction, workRows } from "@/lib/walkin/lead-page";
import { STAGE_GROUP_LABELS, STAGE_GROUP_TONES } from "@/lib/walkin/lead-stage";
import { staffSchema } from "@/lib/walkin/models";
import { surveyChoice } from "@/lib/walkin/privacy";
import { formatEnquiryTime } from "@/lib/walkin/enquiry";
import { webEnquiryForLead } from "@/lib/walkin/enquiry-queries";
import { PageSkeleton } from "@/app/(backoffice)/walkin/page-skeleton";
import { AppShell } from "@/app/(backoffice)/walkin/app-shell";
import { EvidenceHistory, SurveyChoice, SurveyChoiceStatus } from "@/app/(backoffice)/walkin/privacy-controls";
import { ClosedBand, CloseLead } from "@/app/(backoffice)/walkin/status-controls";
import { CustomerWork } from "./customer-work";
import { detailCardClass, SectionTitle } from "./section-title";
import { SurveyAnswers } from "./survey-answers";
import { surveyAnswer, surveyAnswerGroups } from "@/lib/walkin/survey-answers";
import { OpenProject } from "@/app/(backoffice)/walkin/project-controls";
import { OpenProjectDialog, OpenProjectTrigger } from "./open-project-dialog";
import { ReassignLead } from "./reassign-lead";
import { Drawer } from "@/components/drawer";
import { Button, buttonVariants } from "@/components/ui/button";
import { DialogClose } from "@/components/ui/dialog";
import { BrandMark } from "@/components/brand-tag";
import { DetailColumns, SideCard, SideRows } from "@/components/detail-columns";
import { HeaderMenu, type MenuItem } from "@/components/menu-popover";
import { Badge } from "@/components/ui/badge";
import { Status } from "@/components/status";
import { cn } from "@/lib/utils";
import { BackLink } from "@/components/back-link";

export const metadata = { title: "รายละเอียดผู้สนใจ · Taraville Group", robots: { index: false, follow: false } };
type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string }> };
export default function LeadPage(props: Props) {
  return <Suspense fallback={<PageSkeleton />}><Detail {...props} /></Suspense>;
}
async function Detail({ params, searchParams }: Props) {
  const { id } = await params;
  const session = await leadDetail(id);
  const { lead, staff, events } = session;
  const canEdit = staff.role === "executive" || lead.owner_id === staff.id;
  const isExecutive = staff.role === "executive";
  const [work, { projects, names }, group, info, actors, owners, fromWeb] = await Promise.all([
    leadWork(session.supabase, lead.id), leadProjects(session), leadStageGroup(session), closeInfo(session), evidenceActors(session),
    isExecutive ? saleOwners(session) : Promise.resolve([]), webEnquiryForLead(session.supabase, lead.id)]);
  const rows = work && workRows(lead.id, lead.brand, projects, work);
  const live = rows?.filter(row => !row.isFinished) ?? [];
  const isClosed = Boolean(lead.closed_at);
  const canOpenBkp = work?.canOpenProject && lead.brand === "BAAN_KUNAPAP" && canEdit && !isClosed;
  const action = rows ? primaryAction(group, live.length) : null;
  const openProject = canOpenBkp ? <OpenProjectDialog key={lead.version} label={action === "open" ? undefined : "เปิดโครงการเพิ่ม"} isText={action !== "open"}><OpenProject lead={lead} /></OpenProjectDialog>
    : work?.canCreate && !isClosed && <Link href={`/sales/new?lead=${lead.id}`} prefetch={false} className={action === "open" ? buttonVariants() : textActionClass}>{action === "open" ? "เปิดโครงการ" : "เปิดโครงการเพิ่ม"}</Link>;
  const emptyAction = action === "open" && (canOpenBkp ? <OpenProjectTrigger />
    : work?.canCreate && !isClosed && <Link href={`/sales/new?lead=${lead.id}`} prefetch={false} className={buttonVariants({ variant: "outline" })}>เปิดโครงการ</Link>);
  const blockers = closeBlockers(projects, work);
  const saved = (await searchParams).saved === "1";
  const ownerResult = await session.supabase.from("staff").select("id,full_name,role,is_active").eq("id", lead.owner_id).maybeSingle();
  if (ownerResult.error) throw new Error("โหลดผู้ดูแลไม่ได้ กรุณาลองใหม่");
  const owner = staffSchema.nullable().parse(ownerResult.data);
  const currentOwner = owner ? `${owner.full_name}${owner.is_active ? "" : " (ปิดใช้งาน)"}` : "ผู้ดูแลเดิม";
  const choice = surveyChoice(events);
  const hasAnswers = surveyAnswerGroups(lead.brand, lead.survey).some(({ questions }) => questions.some(({ key }) => key !== "sales_staff" && surveyAnswer(lead.survey, key)));
  const menu: MenuItem[] = [
    ...(isExecutive ? [{ label: "เปลี่ยนผู้ดูแล", opens: "open-owner" }] : []),
    ...(canEdit ? [{ label: "เปลี่ยนตัวเลือกแบบสอบถาม", opens: "open-survey" }] : []),
    { label: "ประวัติหลักฐานและความยินยอม", opens: "open-history" },
    // A running Project blocks closing, so the item says why instead (ADR 0008, 0100).
    ...(!canEdit || isClosed ? [] : blockers.length ? [{ label: "ปิด Lead", note: `โครงการ ${blockers.join(", ")} ยังไม่จบ ผู้บริหารต้องปิดหรือยกเลิกโครงการก่อน` }]
      : [{ label: "ปิด Lead", opens: "open-close", isDanger: true }]),
  ];
  // The menu presses the same opener, which only shows while the choice itself is on the page.
  const surveyDrawer = canEdit && <Drawer name="survey" title="ตัวเลือกแบบสอบถามเพิ่มเติม" trigger={choice === true ? <button id="open-survey" hidden /> : <Button id="open-survey" variant="outline">เปลี่ยนตัวเลือก</Button>}>
    <SurveyChoice lead={lead} choice={choice} /></Drawer>;
  return <AppShell staff={staff} wide><div className="grid gap-5">
    <header className="grid gap-3">
      <BackLink href="/leads" className="justify-self-start">ลูกค้า (Lead)</BackLink>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="m-0 text-title font-bold wrap-anywhere">{lead.name_title} {lead.first_name} {lead.last_name}</h1>
          <p className="m-0 mt-1 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
            <Status tone={STAGE_GROUP_TONES[group]}>{STAGE_GROUP_LABELS[group]}{live.length > 1 ? ` · ${live.length} โครงการ` : ""}</Status>
            <span className="inline-flex items-center gap-1.5"><BrandMark brand={lead.brand} />{brandLabels[lead.brand]}</span>
            {lead.privacy_mode === "synthetic" && <Badge variant="secondary" className="px-3 py-0 font-bold text-muted-foreground">ข้อมูลสมมติสำหรับทดสอบ</Badge>}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {saved && <Button asChild variant="outline"><Link href="/walkin" prefetch={false}>รับลูกค้ารายถัดไป</Link></Button>}
          {canEdit && <Button asChild variant="outline"><Link href={`/leads/${lead.id}/edit`} prefetch={false}><Pencil aria-hidden="true" />แก้ไขข้อมูล</Link></Button>}
          <HeaderMenu label="เพิ่มเติม" items={menu} />
          {action === "open" && openProject}
          {action === "continue" && live[0].href && <Button asChild><Link href={live[0].href} prefetch={false}>{live[0].isHalfOpen ? "ลองเปิดโครงการอีกครั้ง" : `ไปที่โครงการ ${live[0].code}`}</Link></Button>}
        </div>
      </div>
      {!canEdit && <p className="m-0 text-sm text-muted-foreground">ดูได้อย่างเดียว เจ้าของรายการและผู้บริหารมีสิทธิ์แก้ไข</p>}
    </header>
    {isExecutive && <Drawer name="owner" title="เปลี่ยนผู้ดูแล" trigger={<button id="open-owner" hidden />}><ReassignLead lead={lead} owners={owners} /></Drawer>}
    <Drawer name="history" title={`ประวัติหลักฐาน (${events.length})`} footer={<DialogClose asChild><Button variant="outline">ปิด</Button></DialogClose>} trigger={<button id="open-history" hidden />}>
      <EvidenceHistory events={events} actors={actors} /></Drawer>
    {canEdit && !isClosed && !blockers.length && <CloseLead lead={lead} openerId="open-close" openWorkCount={lead.brand === "TARAVILLE" ? live.length : 0}
      hasCompletedSale={Boolean(work?.cases.some(item => item.status === "completed"))} />}
    {isClosed && <ClosedBand lead={lead} info={info} canReopen={canEdit} />}
    <DetailColumns side={<>
      <SideCard title="ติดต่อ">
        <p className="flex items-center gap-2 text-lg font-semibold tabular-nums"><Phone size={18} aria-hidden className="text-primary" />{lead.phone}</p>
        <SideRows rows={[["LINE ID", lead.line_id || "ไม่ได้ระบุ"], ["รู้จักจาก", surveyAnswer(lead.survey, "channel") || "ไม่ได้ระบุ"], ["ผู้ดูแล", currentOwner], ["ลงทะเบียน", shortDay(lead.created_at)]]} />
      </SideCard>
      {fromWeb && <SideCard title={fromWeb.status === "converted" ? "มาจากเว็บไซต์" : "มีเรื่องซ้ำจากเว็บไซต์"}>
        <p className="whitespace-pre-wrap wrap-anywhere">{fromWeb.message || "ไม่มีข้อความ"}</p>
        <SideRows rows={[["ส่งเมื่อ", formatEnquiryTime(fromWeb.submitted_at)], ["แบบบ้านที่สนใจ", fromWeb.model_code || "ไม่ได้ระบุ"]]} />
      </SideCard>}
    </>}>
      <CustomerWork rows={rows} names={names} isClosed={isClosed} action={action === "open" ? undefined : openProject} emptyAction={emptyAction} />
      <section>
        <SectionTitle title="ความต้องการของลูกค้า">
          {/* A full load: the edit form streams in after a soft navigation, so Link's hash scroll finds no #survey yet. */}
          {canEdit && (choice !== false || hasAnswers) && <a href={`/leads/${lead.id}/edit#survey`} className={textActionClass}>แก้คำตอบ</a>}
        </SectionTitle>
        <div className="grid gap-3">
          {choice === true ? surveyDrawer : <div className={cn(detailCardClass, "flex flex-wrap items-center justify-between gap-3 px-4 py-4")}>
            <div className="grid justify-items-start gap-1"><SurveyChoiceStatus choice={choice} />
              {choice === false && <p className="m-0 text-sm text-muted-foreground">ติดต่อกลับได้ตามเบอร์ที่ให้ไว้ ถ้าลูกค้าเปลี่ยนใจให้บันทึกความยินยอมก่อนถาม</p>}</div>
            {surveyDrawer}
          </div>}
          {(choice !== false || hasAnswers) && <SurveyAnswers brand={lead.brand} survey={lead.survey} />}
        </div>
      </section>
    </DetailColumns>
  </div></AppShell>;
}
