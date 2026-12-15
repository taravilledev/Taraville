import { useId } from "react";
import Link from "next/link";
import { ActionForm } from "@/app/(backoffice)/walkin/action-form";
import type { SalesBootstrap } from "@/lib/sales/models";
import { createCase } from "../actions";
import { PlotTable } from "./plot-table";
import { noticeClass } from "@/components/notice";
import { buttonVariants } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { NativeSelect } from "@/components/ui/native-select";

type Lead = SalesBootstrap["leads"][number];

export function NewCaseForm({ workspace, lead, projects, projectId, requestId, q, dev }: {
  workspace: SalesBootstrap; lead: Lead; projects: { id: string; code: string }[]; projectId: string; requestId: string; q: string; dev: string;
}) {
  const id = useId();
  const units = workspace.developments.filter(development => development.is_active)
    .map(development => ({ ...development, units: development.units.filter(unit => unit.is_active && unit.is_available) }))
    .filter(development => development.units.length > 0);
  if (lead.brand === "TARAVILLE" && !units.length) return <div className={noticeClass}>
    <h2>ยังไม่มีบ้าน/แปลงว่างให้เปิดโครงการ</h2>
    <p>ต้องมีบ้าน/แปลงว่างก่อน จึงจะเปิดร่างโครงการได้</p>
    {workspace.can_catalog ? <Link className={buttonVariants({ variant: "outline", size: "auto" })} href="/sales/settings/catalog" prefetch={false}>จัดการหมู่บ้านและบ้าน/แปลง</Link>
      : <p>ติดต่อผู้มีสิทธิ์จัดการหมู่บ้านและบ้าน/แปลงเพื่อเพิ่มหรือปล่อยแปลง</p>}
  </div>;
  if (lead.brand === "TARAVILLE") return <PlotTable leadId={lead.id} requestId={requestId} q={q} dev={dev} baseHref={`/sales/new?lead=${lead.id}`}
    plots={units.flatMap(development => development.units.map(unit => ({
      id: unit.id, developmentId: development.id, code: unit.code, location: development.name, address: development.address,
      details: unit.is_finished ? { ...unit.details, build_status: "บ้านเสร็จแล้ว" } : unit.details, price: unit.list_price_cents,
    })))} />;
  return <ActionForm action={createCase} label="เปิดโครงการ">
    <input type="hidden" name="request_id" value={requestId} />
    <div className="grid grid-cols-2 gap-4 max-[640px]:grid-cols-1">
      <input type="hidden" name="lead_id" value={lead.id} />
      <Field className="col-span-full"><FieldLabel htmlFor={`${id}-project_id`}>โครงการ</FieldLabel><NativeSelect id={`${id}-project_id`} name="project_id" required defaultValue={projectId}>
        <option value="" disabled>เลือกโครงการ</option>{projects.map(project => <option key={project.id} value={project.id}>{project.code}</option>)}
      </NativeSelect></Field>
      <input type="hidden" name="customer_id" value="" />
    </div>
    <p className="text-sm text-muted-foreground">เปิดเป็นร่างสำหรับโครงการที่เลือก สามารถกรอกข้อมูลต่อได้หลังเปิดโครงการ</p>
  </ActionForm>;
}
