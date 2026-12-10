import "server-only";
import { requireStaff } from "@/lib/supabase/staff";
import { enquiryListSchema, leadEnquirySchema } from "./enquiry";
import { staffSchema } from "./models";

type Session = Awaited<ReturnType<typeof requireStaff>>;

export async function webEnquiries(session: Session, includeClosed: boolean) {
  const { data, error } = await session.supabase.rpc("web_enquiry_list", { p_include_closed: includeClosed });
  if (error) throw new Error("โหลดเรื่องจากเว็บไซต์ไม่ได้ กรุณาลองใหม่");
  return enquiryListSchema.parse(data);
}

/** Who an executive may hand an enquiry to: any active Staff or Executive (web_enquiry_reassign accepts both). */
export async function handlerCandidates(session: Session) {
  const { data, error } = await session.supabase.from("staff").select("id,full_name,role,is_active")
    .eq("is_active", true).order("full_name");
  if (error) throw new Error("โหลดรายชื่อพนักงานไม่ได้ กรุณาลองใหม่");
  return staffSchema.array().parse(data);
}

/** The nav badge. A failed count shows no badge: the sidebar must never take the page down. */
export async function newEnquiryCount(supabase: Session["supabase"]): Promise<number | null> {
  try {
    const { data, error } = await supabase.rpc("web_enquiry_new_count");
    return error || !Number.isInteger(data) ? null : (data as number);
  } catch { return null; }
}

/** The Lead page block. Never throws: a Lead page without the block is better than no Lead page. */
export async function webEnquiryForLead(supabase: Session["supabase"], leadId: string) {
  try {
    const { data, error } = await supabase.rpc("web_enquiry_for_lead", { p_lead_id: leadId });
    return error ? null : leadEnquirySchema.parse(data);
  } catch { return null; }
}
