import { Suspense } from "react";
import Link from "next/link";
import { randomUUID } from "node:crypto";
import { requireStockStaff } from "@/lib/supabase/staff";
import { openingState } from "@/lib/stock/opening";
import { bpToPercent, formatThaiDate } from "@/lib/stock/opening-input";
import { PageSkeleton } from "@/app/(backoffice)/walkin/page-skeleton";
import { AppShell } from "@/app/(backoffice)/walkin/app-shell";
import { ActionForm } from "@/app/(backoffice)/walkin/action-form";
import { pageHeaderClass } from "@/components/page-header";
import { Panel } from "@/components/panel";
import { textActionClass } from "@/components/action-link-styles";
import { formHintClass } from "@/components/form-card";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { saveCutover, saveVatRate } from "./actions";

export const metadata = { title: "ตั้งค่าสต็อก · สต็อก · Taraville Group", robots: { index: false, follow: false } };
export default function StockSettingsPage() {
  return <Suspense fallback={<PageSkeleton />}><StockSettings /></Suspense>;
}

async function StockSettings() {
  const { supabase, staff } = await requireStockStaff();
  const state = staff.role === "executive" ? await openingState(supabase) : null;
  const back = <Link className={textActionClass} href="/stock" prefetch={false}>← สต็อก</Link>;
  if (!state) return <AppShell staff={staff}>{back}<Panel className="mt-4"><h1>ตั้งค่าสต็อก</h1><p>ตั้งค่าสต็อกได้เฉพาะผู้บริหาร</p></Panel></AppShell>;
  const { settings } = state;
  const ctx = (requestId: string) => ({ version: settings.version, requestId });
  return <AppShell staff={staff}>
    {back}
    <div className={`${pageHeaderClass} mt-2`}><div><h1>ตั้งค่าสต็อก</h1><p>ค่าที่ใช้กับบิลซื้อและยอดยกมาทุกใบ</p></div></div>
    <Panel className="mt-6">
      <h2>วันสลับระบบ</h2>
      <p className={formHintClass}>วันที่นับของในคลังเพื่อทำยอดยกมา · บิลที่ลงวันที่ก่อนวันนี้ บรรทัดที่เข้าคลังจะไม่ถูกนับซ้ำ</p>
      {settings.cutover_locked_at
        ? <>
          <Field><FieldLabel htmlFor="cutover-locked">วันสลับระบบ</FieldLabel>
            <Input id="cutover-locked" type="date" readOnly value={settings.cutover_date ?? ""} /></Field>
          <p className={`${formHintClass} mt-3`}>ล็อกแล้ว · เปลี่ยนไม่ได้หลังยืนยันยอดยกมาหรือบิลซื้อใบแรก
            {/* The lock date, not the count in force: a replacement count or a bill (B5) is not what locked it. */}
            {` (ล็อกเมื่อ ${formatThaiDate(settings.cutover_locked_at)})`}</p>
        </>
        : <ActionForm action={saveCutover.bind(null, ctx(randomUUID()))} label="บันทึก">
          <Field><FieldLabel htmlFor="cutover-date">วันสลับระบบ *</FieldLabel>
            <Input id="cutover-date" name="cutover_date" type="date" required defaultValue={settings.cutover_date ?? ""} /></Field>
          <p className={`${formHintClass} mt-2`}>ตั้งวันก่อนนับยอดยกมา · เมื่อยืนยันยอดยกมาหรือบิลใบแรกแล้วจะเปลี่ยนไม่ได้อีก</p>
        </ActionForm>}
    </Panel>
    <Panel className="mt-6">
      <h2>อัตรา VAT</h2>
      <ActionForm action={saveVatRate.bind(null, ctx(randomUUID()))} label="บันทึก">
        <Field><FieldLabel htmlFor="vat-rate">อัตรา VAT (%) *</FieldLabel>
          <Input id="vat-rate" name="vat_rate" required inputMode="decimal" pattern="[0-9]{1,3}(\.[0-9]{1,2})?" defaultValue={bpToPercent(settings.vat_rate_bp)} /></Field>
        <p className={`${formHintClass} mt-2`}>เปลี่ยนแล้วใช้กับบิลที่ยืนยันหลังจากนี้ · บิลเดิมไม่เปลี่ยน</p>
      </ActionForm>
    </Panel>
  </AppShell>;
}
