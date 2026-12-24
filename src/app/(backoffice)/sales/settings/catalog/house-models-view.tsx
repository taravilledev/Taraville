import { randomUUID } from "node:crypto";
import type { ComponentProps } from "react";
import Link from "next/link";
import { brandLabels, type HouseModel, type SalesBootstrap } from "@/lib/sales/models";
import { BrandTag } from "@/components/brand-tag";
import { DataRow, DataTable } from "@/components/data-table";
import { Drawer } from "@/components/drawer";
import { panelClass } from "@/components/panel";
import { Status } from "@/components/status";
import { buttonVariants } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { cn } from "@/lib/utils";
import { SettingsShell } from "../settings-shell";
import * as ui from "../settings-styles";
import { catalogPage, matchesQuery } from "./catalog-list";
import { HouseModelDelete, HouseModelForm } from "./house-model-form";
import { WebContentForm } from "./web-content-form";
import { webStatuses, type WebContents } from "@/lib/sales/web-content";
import { Pencil, Plus, Search } from "lucide-react";
import { PageStep } from "@/components/ui/icon-button";

const base = "/sales/settings/catalog";
const statuses = { active: "เปิดใช้งาน", inactive: "ปิดใช้งาน" };
const switchClass = "inline-flex w-fit gap-1 rounded-md border bg-card p-1 [&_a]:inline-flex [&_a]:min-h-(--tap-min) [&_a]:items-center [&_a]:rounded-sm [&_a]:px-4 [&_a]:font-semibold [&_a]:text-muted-foreground [&_a]:no-underline [&_a[aria-current=page]]:bg-primary [&_a[aria-current=page]]:text-primary-foreground";

export function CatalogViewSwitch({ view }: { view: "projects" | "models" }) {
  return <nav className={switchClass} aria-label="มุมมองข้อมูลกลาง">
    <Link href={base} prefetch={false} aria-current={view === "projects" ? "page" : undefined}>โครงการหมู่บ้าน</Link>
    <Link href={base + "?view=models"} prefetch={false} aria-current={view === "models" ? "page" : undefined}>แบบบ้าน</Link>
  </nav>;
}

const join = (values: (string | false | null)[]) => values.filter(Boolean).join(" · ") || "—";
const rooms = (model: HouseModel) => join([model.bedrooms != null && `${model.bedrooms} นอน`, model.bathrooms != null && `${model.bathrooms} น้ำ`,
  model.parking != null && `${model.parking} คัน`]);
const areas = (model: HouseModel) => `${model.usable_area_m2 ?? "—"} ตร.ม. · ${model.min_land_wah2 ?? "—"} ตร.ว.`;

export function HouseModelsView({ staff, workspace, params, web }: {
  staff: ComponentProps<typeof SettingsShell>["staff"]; workspace: SalesBootstrap; params: Record<string, string | string[] | undefined>; web: WebContents | null;
}) {
  const get = (key: string) => typeof params[key] === "string" ? params[key] : "";
  const q = get("q").trim().slice(0, 200);
  const brand = Object.hasOwn(brandLabels, get("brand")) ? get("brand") : "";
  const status = Object.hasOwn(statuses, get("status")) ? get("status") : "";
  const canEdit = workspace.can_catalog;
  const models = workspace.house_models.filter(item => matchesQuery(q, [item.code, item.name, item.series])
    && (!brand || item.brand === brand) && (!status || status === (item.is_active ? "active" : "inactive")));
  const page = catalogPage(models, get("page"));
  const series = [...new Set(workspace.house_models.map(item => item.series).filter(Boolean))].sort();
  const filtered = Boolean(q || brand || status);
  const primary = buttonVariants({ size: "auto" });
  const outline = buttonVariants({ variant: "outline", size: "auto" });
  function listHref(target: number) {
    const query = new URLSearchParams({ view: "models" });
    if (q) query.set("q", q);
    if (brand) query.set("brand", brand);
    if (status) query.set("status", status);
    if (target > 1) query.set("page", String(target));
    return base + "?" + query.toString();
  }

  return <SettingsShell staff={staff} workspace={workspace} section="catalog" title="ตั้งค่า" description="ข้อมูลกลางที่ใช้ในงานขายของทั้งสองแบรนด์"
    actions={canEdit && <Drawer name="new-model" title="เพิ่มแบบบ้าน" trigger={<button type="button" className={primary}><Plus aria-hidden="true" />เพิ่มแบบบ้าน</button>}>
      <HouseModelForm series={series} requestId={randomUUID()} />
    </Drawer>}>
    <CatalogViewSwitch view="models" />
    {!canEdit && <p role="note" className={ui.noteClass}><strong>ดูได้อย่างเดียว</strong> · ขอสิทธิ์ “จัดการโครงการหมู่บ้านและบ้าน/แปลง” จากผู้บริหารเพื่อเพิ่มหรือแก้ไข</p>}
    <form className={cn(panelClass, ui.filtersClass)} action={base} role="search">
      <input type="hidden" name="view" value="models" />
      <Field><FieldLabel htmlFor="model-q">ค้นหาแบบบ้าน</FieldLabel><Input id="model-q" type="search" name="q" maxLength={200} defaultValue={q} placeholder="รหัส ชื่อ หรือซีรีส์" /></Field>
      <Field><FieldLabel htmlFor="model-brand">แบรนด์</FieldLabel><NativeSelect id="model-brand" name="brand" defaultValue={brand}>
        <option value="">ทุกแบรนด์</option>
        {Object.entries(brandLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </NativeSelect></Field>
      <Field><FieldLabel htmlFor="model-status">สถานะ</FieldLabel><NativeSelect id="model-status" name="status" defaultValue={status}>
        <option value="">ทุกสถานะ</option>
        {Object.entries(statuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </NativeSelect></Field>
      <button className={primary}><Search aria-hidden="true" />ค้นหา</button>
      {filtered && <Link href={base + "?view=models"} className={outline} prefetch={false}>ล้างตัวกรอง</Link>}
    </form>
    {!page.rows.length ? <p className={panelClass}>{filtered ? "ไม่พบรายการตามตัวกรอง"
      : canEdit ? "ยังไม่มีแบบบ้าน · เพิ่มแบบบ้านก่อน แล้วจึงผูกกับแปลงและทำหน้าเว็บได้" : "ยังไม่มีแบบบ้าน · ติดต่อผู้บริหารให้เพิ่มแบบบ้าน"}</p>
      : <DataTable label="รายการแบบบ้าน">
        <thead><tr><th scope="col">แบบบ้าน</th><th scope="col">แบรนด์</th><th scope="col">ซีรีส์</th><th scope="col">ห้อง · จอดรถ</th>
          <th scope="col">พื้นที่ใช้สอย · ที่ดินขั้นต่ำ</th><th scope="col">สถานะ</th>{web && <th scope="col">หน้าเว็บ</th>}{(canEdit || web) && <th scope="col">ดำเนินการ</th>}</tr></thead>
        <tbody>{page.rows.map(model => { const content = web?.house_models.find(item => item.target_id === model.id); return <DataRow key={model.id}>
          <td><span className="font-bold">{model.code}</span><small className="block text-muted-foreground">{model.name}</small></td>
          <td><BrandTag brand={model.brand} /></td>
          <td>{model.series || "—"}</td>
          <td>{rooms(model)}</td>
          <td>{areas(model)}</td>
          <td><Status tone={model.is_active ? "success" : "inactive"}>{model.is_active ? "เปิดใช้งาน" : "ปิดใช้งาน"}</Status></td>
          {web && <td>{content ? webStatuses[content.status] : "ยังไม่มี"}</td>}
          {(canEdit || web) && <td><div className="flex flex-wrap gap-2">
            {canEdit && <Drawer name={`model-${model.id}`} title={"แก้ไขแบบบ้าน " + model.code}
              trigger={<button type="button" className={cn(outline, "relative z-2")} aria-label={"แก้ไขแบบบ้าน " + model.code}><Pencil aria-hidden="true" />แก้ไข</button>}>
              <HouseModelForm model={model} series={series} requestId={randomUUID()} />
              <HouseModelDelete model={model} requestId={randomUUID()} />
            </Drawer>}
            {web && <Drawer name={`model-web-${model.id}`} title={"หน้าเว็บแบบบ้าน " + model.code}
              trigger={<button type="button" className={cn(outline, "relative z-2")} aria-label={"หน้าเว็บแบบบ้าน " + model.code}>หน้าเว็บ</button>}>
              <WebContentForm kind="house_model" target={{ id: model.id, name: model.name }} content={content} requestId={randomUUID()} />
            </Drawer>}
          </div></td>}
        </DataRow>; })}</tbody>
      </DataTable>}
    <footer className={ui.footerClass}>
      <p className="text-sm text-muted-foreground">{models.length} รายการ{page.pages > 1 && ` · หน้า ${page.page} จาก ${page.pages}`}</p>
      {page.pages > 1 && <nav className="flex flex-wrap items-center gap-3" aria-label="หน้ารายการ">
        {page.page > 1 && <PageStep to="prev" href={listHref(page.page - 1)} />}
        {page.page < page.pages && <PageStep to="next" href={listHref(page.page + 1)} />}
      </nav>}
    </footer>
  </SettingsShell>;
}
