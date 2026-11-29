import { Suspense } from "react";
import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { salesBootstrap } from "@/lib/sales/queries";
import { capabilityLabels, type Capability } from "@/lib/sales/models";
import { PageSkeleton } from "@/app/walkin/page-skeleton";
import { ActionForm } from "@/app/walkin/action-form";
import { setCapability } from "../../actions";
import { SettingsLinks, SettingsShell, type SettingsPageProps } from "../settings-shell";
import { cn } from "@/lib/utils";
import * as ui from "../settings-styles";
import { panelClass } from "@/components/panel";
import { Field, FieldLabel } from "@/components/ui/field";
import { NativeSelect } from "@/components/ui/native-select";

const base = "/sales/settings/permissions";
const groups = {
  "งานขายและทะเบียน": ["case", "catalog"],
  "สัญญาและตรวจรับ": ["contract", "acceptance"],
  "การเงินและเอกสารรับเงิน": ["financial", "billing", "receipt", "refund"],
};

export const metadata = { title: "จัดสิทธิ์งานและการเงิน · Taraville Group", robots: { index: false, follow: false } };
export default function PermissionsPage(props: SettingsPageProps) {
  return <Suspense fallback={<PageSkeleton />}><Permissions {...props} /></Suspense>;
}

async function Permissions({ searchParams }: SettingsPageProps) {
  const { staff, workspace } = await salesBootstrap();
  if (!workspace.can_admin) redirect("/dashboard");
  const raw = (await searchParams).staff;
  const people = workspace.staff.filter(user => user.is_active);
  const user = people.find(person => person.id === raw);
  const roleLabel = (role: string) => role === "executive" ? "ผู้บริหาร" : role === "staff" ? "พนักงานสต็อก" : "ฝ่ายขาย";
  const shell = { staff, workspace, section: "permissions" as const };
  if (!user) return <SettingsShell {...shell} title="จัดสิทธิ์งานและการเงิน" description="เลือกพนักงานเพื่อดูหรือแก้ไขสิทธิ์">
    {people.length ? <SettingsLinks items={people.map(person => ({
      href: base + "?staff=" + person.id, title: person.full_name, description: roleLabel(person.role),
    }))} /> : <p className={panelClass}>ยังไม่มีพนักงานที่เปิดใช้งาน</p>}
  </SettingsShell>;

  return <SettingsShell {...shell} title={user.full_name} description={roleLabel(user.role)} back={{ href: base, label: "จัดสิทธิ์งานและการเงิน" }}>
    {user.role !== "staff" && <aside className={ui.permissionHelpClass} aria-label="วิธีตั้งสิทธิ์">
      <p>เลือกการเข้าถึงและขอบเขต แล้วกด <strong>บันทึกสิทธิ์</strong> ในแถวที่แก้ไข</p>
      <p><strong>เฉพาะของตน</strong> ยึดผู้รับผิดชอบโครงการสำหรับการดู แก้ไข และตรวจรับงาน ส่วนการเปิดโครงการและสิทธิ์ด้านสัญญาหรือการเงินยึดเจ้าของ Lead ปัจจุบัน</p>
      <p>ค่าเริ่มต้นของฝ่ายขายทำงานของตนได้ครบตั้งแต่เปิดโครงการจนยืนยันรับเงินและออกใบเสร็จ ส่วนแก้ใบเสร็จ คืนเงิน แก้สัญญา ปิดงาน และแคตตาล็อก ต้องตั้งเฉพาะคน</p>
      <p>ผู้ขอคืนเงินอนุมัติคำขอของตนเองไม่ได้</p>
    </aside>}
    {user.role === "staff" ? <p className={panelClass}>ยังไม่มีสิทธิ์งานสต็อกให้ตั้งค่า บัญชีนี้ใช้ได้เฉพาะงานสต็อก</p>
      : Object.entries(groups).map(([title, prefixes]) => <section key={title} className={cn(panelClass, ui.permissionGroupClass)}>
      <h2 className="m-0 mb-3">{title}</h2>
      {(Object.keys(capabilityLabels) as Capability[]).filter(action => prefixes.includes(action.split(".")[0])).map(action => {
        const override = user.capabilities.find(item => item.action === action);
        // Mirrors private.sales_allowed (ADR 0054): Sales run the whole loop on their own work.
        const ownDefault = ["case.view", "case.create", "case.edit", "financial.view", "financial.prepare", "billing.issue",
          "acceptance.record", "contract.sign", "financial.confirm", "receipt.issue"].includes(action);
        const enabled = override?.enabled ?? (user.role === "executive" || (ownDefault && (user.role === "sale" || action === "financial.view")));
        const scope = override?.scope ?? (user.role === "executive" ? "all" : "own");
        return <section key={action} className={ui.permissionRowClass} aria-labelledby={action}>
          <div className={ui.permissionTitleClass}>
            <h3 id={action}>{capabilityLabels[action]}</h3>
            <small className={ui.permissionSourceClass} data-custom={Boolean(override)}>{override ? "ตั้งค่าเฉพาะคน" : "ค่าเริ่มต้นตามบทบาท"}</small>
          </div>
          <ActionForm action={setCapability} label="บันทึกสิทธิ์" inline>
            <input type="hidden" name="staff_id" value={user.id} /><input type="hidden" name="capability" value={action} /><input type="hidden" name="request_id" value={randomUUID()} />
            <div className={ui.permissionFieldsClass}>
              <Field><FieldLabel htmlFor={`perm-${user.id}-${action}-enabled`}>การเข้าถึง</FieldLabel><NativeSelect id={`perm-${user.id}-${action}-enabled`} name="enabled" defaultValue={String(enabled)}><option value="true">อนุญาต</option><option value="false">ไม่อนุญาต</option></NativeSelect></Field>
              <Field><FieldLabel htmlFor={`perm-${user.id}-${action}-scope`}>ขอบเขต</FieldLabel><NativeSelect id={`perm-${user.id}-${action}-scope`} name="scope" defaultValue={action === "catalog.manage" ? "all" : scope}>{action !== "catalog.manage" && <option value="own">เฉพาะของตน</option>}<option value="all">ทุกรายการ</option></NativeSelect></Field>
            </div>
          </ActionForm>
        </section>;
      })}
    </section>)}
  </SettingsShell>;
}
