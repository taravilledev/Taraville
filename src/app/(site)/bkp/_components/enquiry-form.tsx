"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useActionState, useEffect, useRef } from "react";
import { HONEYPOT_FIELD, type EnquiryResult, type EnquiryValues, type FieldName } from "@/lib/site/enquiry";
import { sitePath } from "@/lib/site/site-path";
import { submitEnquiry } from "../contact/actions";
import { ContactActions } from "./contact-actions";

type ModelOption = { code: string; name: string };
const idle: EnquiryResult = { status: "idle" };
const REFUSED = {
  rate_limited: "ส่งข้อมูลหลายครั้งเกินไป กรุณาโทรหรือติดต่อทาง LINE",
  unavailable: "ตอนนี้ส่งแบบฟอร์มไม่ได้ กรุณาโทรหรือติดต่อทาง LINE",
} as const;

type ModelSelectProps = { models: ModelOption[]; chosen?: string; error?: string };
function ModelSelect({ models, chosen = "", error }: ModelSelectProps) {
  return (
    <Field name="model_code" label="แบบบ้านที่อยากได้ (ไม่บังคับ)" error={error}>
      <span className="select-control">
        {/* the key re-mounts the select: React's form reset after a refused submit would otherwise drop the choice */}
        <select key={chosen} id="f-model_code" name="model_code" defaultValue={chosen} aria-invalid={error ? true : undefined} aria-describedby={error ? "e-model_code" : undefined}>
          <option value="">ยังไม่ได้เลือกแบบบ้าน</option>
          {models.map(item => <option key={item.code} value={item.code}>{item.code} · {item.name}</option>)}
        </select>
      </span>
    </Field>
  );
}

// ?model= pre-selects a model only when it is in the published list; anything else is ignored.
function ModelSelectFromUrl({ chosen, ...props }: ModelSelectProps) {
  const raw = useSearchParams().get("model")?.trim().toLowerCase();
  return <ModelSelect {...props} chosen={chosen ?? props.models.find(item => item.code.toLowerCase() === raw)?.code} />;
}

function Field({ name, label, error, children }: { name: FieldName; label: string; error?: string; children: React.ReactNode }) {
  return (
    <div className="field">
      <label htmlFor={`f-${name}`}>{label}</label>
      {children}
      {error && <p className="field-error" id={`e-${name}`}>{error}</p>}
    </div>
  );
}

export function EnquiryForm({ models, followupLabel, noticeVersion }: { models: ModelOption[]; followupLabel: string; noticeVersion: string }) {
  const [state, action, pending] = useActionState(submitEnquiry, idle);
  const formRef = useRef<HTMLFormElement>(null);
  const values: Partial<EnquiryValues> = "values" in state ? state.values : {};
  const errors = state.status === "invalid" ? state.errors : {};
  const aria = (name: FieldName) => ({ id: `f-${name}`, name, "aria-invalid": errors[name] ? true : undefined, "aria-describedby": errors[name] ? `e-${name}` : undefined });

  useEffect(() => {
    if (state.status === "invalid") formRef.current?.querySelector<HTMLElement>("[aria-invalid='true']")?.focus();
  }, [state]);

  if (state.status === "ok") {
    return (
      <div className="form-result" role="status">
        <h2>ได้รับข้อมูลแล้ว เจ้าหน้าที่จะติดต่อกลับโดยเร็ว</h2>
        <p>หากต้องการคุยทันที ติดต่อเราได้ทางโทรศัพท์หรือ LINE</p>
        <ContactActions />
      </div>
    );
  }

  return (
    <form
      ref={formRef}
      noValidate
      // the request id is made at submit time, so it is never in the HTML
      action={formData => { formData.set("request_id", crypto.randomUUID()); action(formData); }}
    >
      {(state.status === "rate_limited" || state.status === "unavailable") && (
        <div className="form-alert" role="alert">
          <p>{REFUSED[state.status]}</p>
          <ContactActions />
        </div>
      )}
      <input type="hidden" name="notice_version" value={noticeVersion} />
      <div className="contact-fields">
        <Field name="name" label="ชื่อที่ให้เราเรียก" error={errors.name}>
          <input {...aria("name")} type="text" placeholder="เช่น คุณบ้านดี" autoComplete="name" maxLength={200} required defaultValue={values.name} />
        </Field>
        <Field name="phone" label="เบอร์โทรติดต่อ" error={errors.phone}>
          <input {...aria("phone")} type="tel" placeholder="ตัวอย่าง 08X XXX XXXX" autoComplete="tel" inputMode="tel" maxLength={30} required defaultValue={values.phone} />
        </Field>
        <Field name="line_id" label="LINE ID (ไม่บังคับ)" error={errors.line_id}>
          <input {...aria("line_id")} type="text" placeholder="เช่น baan.sample" autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={100} defaultValue={values.line_id} />
        </Field>
        <Suspense fallback={<ModelSelect models={models} />}>
          <ModelSelectFromUrl models={models} chosen={errors.model_code ? "" : values.model_code} error={errors.model_code} />
        </Suspense>
        <Field name="message" label="ข้อความ (ไม่บังคับ)" error={errors.message}>
          <textarea {...aria("message")} rows={3} maxLength={500} defaultValue={values.message} />
        </Field>
        <div className="hp" aria-hidden="true">
          <label>อย่ากรอกช่องนี้<input type="text" name={HONEYPOT_FIELD} tabIndex={-1} autoComplete="off" /></label>
        </div>
        <div className="field">
          <label className="check-row" htmlFor="f-followup">
            <input {...aria("followup")} type="checkbox" defaultChecked={values.followup} />
            <span>{followupLabel}</span>
          </label>
          {errors.followup && <p className="field-error" id="e-followup">{errors.followup}</p>}
        </div>
      </div>
      <p className="form-note">บริษัท บ้านคุณภาพ เพชรบูรณ์ จำกัด ใช้ข้อมูลที่ท่านกรอกเพื่อติดต่อกลับ ตอบเรื่องที่ท่านสอบถาม และดำเนินการก่อนทำสัญญาตามที่ท่านร้องขอ ไม่ใช้ส่งโปรโมชั่น · <Link href={sitePath("/privacy")}>อ่านประกาศความเป็นส่วนตัว</Link></p>
      <button className="button full" type="submit" disabled={pending} aria-disabled={pending}>
        {pending ? "กำลังส่ง…" : <>ส่งข้อมูลให้ติดต่อกลับ <span aria-hidden="true">↗</span></>}
      </button>
    </form>
  );
}
