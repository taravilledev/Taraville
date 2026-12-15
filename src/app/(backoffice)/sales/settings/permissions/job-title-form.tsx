"use client";

import { useId } from "react";
import { ActionForm } from "@/app/(backoffice)/walkin/action-form";
import { Field, FieldLabel } from "@/components/ui/field";
import { NativeSelect } from "@/components/ui/native-select";
import { jobTitleLabels, type JobTitle } from "@/lib/staff-labels";
import { saveJobTitle } from "./save-job-title";

export function JobTitleForm({ staffId, jobTitle, requestId }: { staffId: string; jobTitle: JobTitle | null; requestId: string }) {
  const id = useId();
  return <ActionForm action={saveJobTitle} label="บันทึกตำแหน่ง" inline>
    <input type="hidden" name="staff_id" value={staffId} />
    <input type="hidden" name="request_id" value={requestId} />
    <Field className="mb-3">
      <FieldLabel htmlFor={`${id}-title`}>ตำแหน่ง (ป้ายแสดงเท่านั้น ไม่เปลี่ยนสิทธิ์)</FieldLabel>
      <NativeSelect id={`${id}-title`} name="job_title" defaultValue={jobTitle ?? ""}>
        <option value="">ไม่ระบุ</option>
        {Object.entries(jobTitleLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </NativeSelect>
    </Field>
  </ActionForm>;
}
