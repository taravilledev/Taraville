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

// ?model= is shown (and sent) only when it is in the published list; anything else is ignored.
function ModelInterest({ models, dropped }: { models: ModelOption[]; dropped: boolean }) {
  const raw = useSearchParams().get("model")?.trim().toLowerCase();
  const model = raw && !dropped ? models.find(item => item.code.toLowerCase() === raw) : undefined;
  if (!model) return null;
  return (
    <p className="form-model">
      <input type="hidden" name="model_code" value={model.code} />
      แบบบ้านที่สนใจ: <strong>{model.code} · {model.name}</strong>
    </p>
  );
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
        <Suspense fallback={null}><ModelInterest models={models} dropped={Boolean(errors.model_code)} /></Suspense>
        {errors.model_code && <p className="field-error" role="alert">{errors.model_code}</p>}
        <Field name="name" label="ชื่อ" error={errors.name}>
          <input {...aria("name")} type="text" autoComplete="name" maxLength={200} required defaultValue={values.name} />
        </Field>
        <Field name="phone" label="เบอร์โทร" error={errors.phone}>
          <input {...aria("phone")} type="tel" autoComplete="tel" inputMode="tel" maxLength={30} required defaultValue={values.phone} />
        </Field>
        <Field name="line_id" label="LINE ID (ไม่บังคับ)" error={errors.line_id}>
          <input {...aria("line_id")} type="text" autoComplete="off" maxLength={100} defaultValue={values.line_id} />
        </Field>
        <Field name="message" label="ข้อความ (ไม่บังคับ)" error={errors.message}>
          <textarea {...aria("message")} rows={4} maxLength={500} defaultValue={values.message} />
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
        {pending ? "กำลังส่ง…" : "ส่งข้อมูล"}
      </button>
    </form>
  );
}
