import { Suspense } from "react";
import { redirect } from "next/navigation";
import { salesBootstrap } from "@/lib/sales/queries";
import { capabilityLabels, type Capability } from "@/lib/sales/models";
import { PageSkeleton } from "@/app/(backoffice)/walkin/page-skeleton";
import { SettingsShell, type SettingsPageProps } from "../settings-shell";
import { DataRow, DataTable, RowLink } from "@/components/data-table";
import { panelClass } from "@/components/panel";
import { formErrorClass } from "@/components/form-feedback";
import { randomUUID } from "node:crypto";
import { roleWithTitle } from "@/lib/staff-labels";
import { defaultEnabled, defaultScope, isScopeFixed, parseCapabilityDefaults } from "./capability-defaults";
import { JobTitleForm } from "./job-title-form";
import { PermissionMatrix, type MatrixGroup } from "./permission-matrix";

const base = "/sales/settings/permissions";
const groupPrefixes = {
  "งานขายและทะเบียน": ["case", "catalog"],
  "สัญญาและตรวจรับ": ["contract", "acceptance"],
  "การเงินและเอกสารรับเงิน": ["financial", "billing", "receipt", "refund"],
};
const stockGroup = { "งานสต็อก": ["stock"] };
const websiteGroup = { "เว็บไซต์": ["website"] };

export const metadata = { title: "จัดสิทธิ์งานและการเงิน · Taraville Group", robots: { index: false, follow: false } };
export default function PermissionsPage(props: SettingsPageProps) {
  return <Suspense fallback={<PageSkeleton />}><Permissions {...props} /></Suspense>;
}

async function Permissions({ searchParams }: SettingsPageProps) {
  const { staff, workspace, supabase } = await salesBootstrap();
  if (!workspace.can_admin) redirect("/dashboard");
  const raw = (await searchParams).staff;
  const people = workspace.staff.filter(user => user.is_active);
  // Accounts not yet activated can still be given a job title ahead of time; capabilities need an active account (sales_set_capability).
  const inactive = workspace.staff.filter(user => !user.is_active);
  const user = workspace.staff.find(person => person.id === raw);
  const shell = { staff, workspace, section: "permissions" as const };
  if (!user) return <SettingsShell {...shell} title="จัดสิทธิ์งานและการเงิน" description="เลือกพนักงานเพื่อดูหรือแก้ไขสิทธิ์">
    {people.length ? <DataTable label="พนักงานที่ใช้งานอยู่">
      <thead><tr><th scope="col">ชื่อ</th><th scope="col">ตำแหน่ง</th><th scope="col">สิทธิ์ที่ตั้งเฉพาะคน</th></tr></thead>
      <tbody>{people.map(person => <DataRow key={person.id}>
        <td><RowLink href={base + "?staff=" + person.id} className="font-semibold">{person.full_name}</RowLink></td>
        <td>{roleWithTitle(person.role, person.job_title)}</td>
        <td>{person.capabilities.length ? `${person.capabilities.length} รายการ` : "ไม่มี (ใช้ค่าเริ่มต้น)"}</td>
      </DataRow>)}</tbody>
    </DataTable> : <p className={panelClass}>ยังไม่มีพนักงานที่เปิดใช้งาน</p>}
    {inactive.length > 0 && <DataTable label="ยังไม่เปิดใช้">
      <thead><tr><th scope="col">ชื่อ (ยังไม่เปิดใช้)</th><th scope="col">ตำแหน่ง</th></tr></thead>
      <tbody>{inactive.map(person => <DataRow key={person.id}>
        <td><RowLink href={base + "?staff=" + person.id} className="font-semibold">{person.full_name}</RowLink></td>
        <td>{roleWithTitle(person.role, person.job_title)}</td>
      </DataRow>)}</tbody>
    </DataTable>}
  </SettingsShell>;

  const back = { href: base, label: "จัดสิทธิ์งานและการเงิน" };
  if (!user.is_active) return <SettingsShell {...shell} title={user.full_name} description={`${roleWithTitle(user.role, user.job_title)} · ยังไม่เปิดใช้`} back={back}>
    <JobTitleForm staffId={user.id} jobTitle={user.job_title ?? null} requestId={randomUUID()} />
    <p className="m-0 text-sm text-muted-foreground">บัญชีนี้ยังไม่เปิดใช้ ตั้งได้เฉพาะตำแหน่ง สิทธิ์รายคนตั้งได้หลังเปิดใช้บัญชี</p>
  </SettingsShell>;
  const { data, error } = await supabase.rpc("sales_capability_defaults");
  const defaults = error ? null : parseCapabilityDefaults(data);
  if (!defaults) return <SettingsShell {...shell} title={user.full_name} description={roleWithTitle(user.role, user.job_title)} back={back}>
    <p className={formErrorClass} role="alert">โหลดค่าเริ่มต้นของสิทธิ์ไม่ได้</p>
  </SettingsShell>;

  const groups: MatrixGroup[] = Object.entries({ ...groupPrefixes, ...stockGroup, ...websiteGroup }).map(([title, prefixes]) => ({
    title,
    rows: (Object.keys(capabilityLabels) as Capability[]).filter(action => prefixes.includes(action.split(".")[0])).map(action => {
      const override = user.capabilities.find(item => item.action === action);
      const fallback = { enabled: defaultEnabled(user.role, action, defaults), scope: defaultScope() };
      const isFixed = isScopeFixed(action);
      return { action, label: capabilityLabels[action], fallback, isOverride: Boolean(override), isScopeFixed: isFixed,
        saved: override ? { enabled: override.enabled, scope: isFixed ? "all" : override.scope } : fallback };
    }),
  }));
  return <SettingsShell {...shell} title={user.full_name} description={roleWithTitle(user.role, user.job_title)} back={back}>
    <JobTitleForm staffId={user.id} jobTitle={user.job_title ?? null} requestId={randomUUID()} />
    <aside className="rounded-lg border bg-card p-4 text-sm text-muted-foreground" aria-label="วิธีตั้งสิทธิ์">
      <p className="m-0">พนักงานมีสิทธิ์เป็นค่าเริ่มต้นเกือบทั้งหมด ยกเว้น 5 รายการที่เป็นของผู้บริหาร: “อนุมัติคืนเงิน” “ยกเลิก/แก้เอกสารใบเสร็จ” “ยกเลิกสัญญา” “แก้ไขข้อตกลงหลังเซ็น” และ “จัดการเนื้อหาหน้าเว็บไซต์” ผู้บริหารเปิดให้รายคนได้ และปิดสิทธิ์รายการใดเฉพาะคนได้ เลือก <strong>เฉพาะของตน</strong> ยึดผู้รับผิดชอบโครงการสำหรับการดู แก้ไข และตรวจรับงาน ส่วนการเปิดโครงการและสิทธิ์ด้านสัญญาหรือการเงินยึดเจ้าของ Lead ปัจจุบัน ผู้ขอคืนเงินอนุมัติคำขอของตนเองไม่ได้ สิทธิ์งานสต็อกและเว็บไซต์ไม่มีตัวเลือกเฉพาะของตน</p>
    </aside>
    <PermissionMatrix staffId={user.id} staffName={user.full_name} groups={groups} />
  </SettingsShell>;
}
