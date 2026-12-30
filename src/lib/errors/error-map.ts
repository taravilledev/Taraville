import type { CaseTab } from "@/lib/sales/case-progress";
import type { TaskName } from "@/lib/sales/tasks";

// One table for every code the sales and walk-in functions raise (ADR 0055). The coverage check in
// src/lib/sales/error-map.check.mts fails when a new code has no entry here.
type FixTask = Extract<TaskName, "close" | "amend" | "design" | "reserve">;
type FixTab = Extract<CaseTab, "design" | "quotation" | "contract" | "money">;
export type FixKind = "issuer" | "permissions" | "lead-project" | `task:${FixTask}` | `tab:${FixTab}`;
export type Fix = { label: string; href: string };
export type FixContext = { caseId?: string; leadId?: string; brand?: string; staffId?: string; isExecutive: boolean };
export type ErrorScope = "sales" | "walkin";
type Group = { codes: string[]; message: string; fix?: FixKind; walkin?: string };

export const staleCase = "ข้อมูลเปลี่ยนแล้ว กรุณาเปิดหน้าใหม่ก่อนบันทึกอีกครั้ง";
export const billingNoteTaken = "เลขใบวางบิลนี้มีในระบบแล้ว ใบนี้ยังไม่ถูกออก กรุณาใช้เลขอื่น";
const staleLead = "ข้อมูลถูกแก้ไขไปแล้ว กรุณาเปิดรายการล่าสุดก่อนแก้ไขอีกครั้ง";
const badData = "ข้อมูลหรือยอดเงินไม่ถูกต้อง กรุณาตรวจสอบก่อนบันทึก";
const badRequest = "คำขอนี้ไม่ถูกต้องหรือหมดอายุแล้ว กรุณาเปิดหน้าใหม่แล้วลองอีกครั้ง หากยังไม่ได้ให้แจ้งผู้บริหาร";
const askExecutive = "ให้ผู้บริหารตั้งค่าก่อน หากคุณไม่ใช่ผู้บริหารกรุณาแจ้งผู้บริหาร";
// Codes users cannot reach through the UI (guards, filters, hidden request fields) share a group message.
const groups: Group[] = [
  { codes: ["invalid_input", "invalid_survey", "unknown_survey_key", "invalid_other"], message: "คำตอบหรือข้อมูลที่กรอกไม่ถูกต้อง กรุณาตรวจทุกช่องแล้วบันทึกใหม่" },
  { codes: ["invalid_contact"], message: "ตรวจชื่อ เบอร์โทร และไอดีไลน์ให้ถูกต้องก่อนบันทึก" },
  { codes: ["invalid_phone"], message: "เบอร์โทรไม่ถูกต้อง กรุณาตรวจเบอร์ให้ครบแล้วบันทึกใหม่" },
  { codes: ["invalid_owner"], message: "ข้อมูลหรือผู้ดูแลไม่ถูกต้อง กรุณาตรวจสอบแล้วลองใหม่" },
  { codes: ["access_denied"], message: "คุณไม่มีสิทธิ์แก้ไขรายการนี้ หรือสิทธิ์เพิ่งเปลี่ยน กรุณาเปิดรายการใหม่" },
  { codes: ["request_conflict"], message: "หน้านี้เปิดค้างไว้และข้อมูลเปลี่ยนแล้ว กรุณาเปิดหน้าใหม่ก่อนบันทึกอีกครั้ง",
    walkin: "คำขอนี้ถูกบันทึกไปแล้วด้วยข้อมูลต่างกัน กรุณาตรวจรายการก่อนเริ่มใหม่" },
  { codes: ["stale_lead", "stale_project"], message: staleLead },
  { codes: ["stale_case", "stale_development", "stale_unit", "stale_house_model", "stale_web_content", "stale_issuer", "stale_document", "stale_product", "stale_supplier", "stale_settings", "stale_opening", "stale_bill"], message: staleCase },
  { codes: ["invalid_lead_state"], message: "สถานะรายการเปลี่ยนไปแล้ว กรุณาเปิดรายการล่าสุดก่อนดำเนินการ" },
  { codes: ["invalid_project_state"], message: "โครงการนี้ไม่อยู่ในสถานะที่ดำเนินการได้ กรุณาเปิดรายการล่าสุด" },
  { codes: ["invalid_close_reason"], message: "เหตุผลการปิดรายการไม่ถูกต้อง หากเลือก “อื่นๆ” ต้องระบุรายละเอียด" },
  { codes: ["invalid_cancel_reason"], message: "กรุณาระบุเหตุผลการยกเลิก (ไม่เกิน 500 ตัวอักษร)" },
  { codes: ["survey_consent_required"], message: "ลูกค้ายังไม่ยินยอมให้เก็บแบบสอบถาม จึงบันทึกคำตอบไม่ได้ กรุณาตรวจการยินยอมก่อน" },
  { codes: ["invalid_privacy_choice"], message: "ตัวเลือกความยินยอมไม่ถูกต้อง กรุณาเลือกใหม่แล้วบันทึกอีกครั้ง" },
  { codes: ["legacy_request_no_evidence"], message: "รายการเก่านี้ไม่มีหลักฐานความยินยอมเดิม จึงบันทึกซ้ำไม่ได้ กรุณาเริ่มรายการใหม่" },
  { codes: ["immutable_privacy_event", "document_history_preserved", "issued_document_immutable", "cancelled_document_immutable", "money_history_preserved"],
    message: "เอกสารและประวัติที่ออกแล้วแก้ตรงๆ ไม่ได้ ให้ใช้ขั้นตอนแก้ไขหรือยกเลิกในระบบแทน" },
  { codes: ["invalid_brand", "invalid_status", "invalid_report_filter", "invalid_date_range", "invalid_version", "invalid_request", "request_id_required",
    "invalid_case_reference", "invalid_house_brief_case", "approved_case_required", "lead_not_found", "lead_has_project"], message: badRequest },
  { codes: ["staff_not_found"], message: "ไม่พบบัญชีพนักงานนี้ กรุณาโหลดหน้าใหม่" },
  { codes: ["active_staff_required"], message: "บัญชีผู้ใช้นี้ถูกปิดใช้งานแล้ว กรุณาแจ้งผู้บริหารให้ตรวจสอบ" },
  { codes: ["executive_required"], message: "ทำรายการนี้ได้เฉพาะผู้บริหาร กรุณาแจ้งผู้บริหาร" },
  { codes: ["sales_permission_denied"], fix: "permissions", message: "บัญชีของคุณยังไม่มีสิทธิ์ทำรายการนี้ กรุณาแจ้งผู้บริหารให้เปิดสิทธิ์ หรือให้ผู้ที่มีสิทธิ์ทำแทน" },
  { codes: ["case_unavailable", "customer_unavailable", "document_unavailable"], message: "ไม่พบรายการนี้ หรือบัญชีของคุณไม่มีสิทธิ์เปิดดู กรุณากลับไปเลือกจากรายการงานใหม่" },
  { codes: ["lead_unavailable"], fix: "lead-project", message: "ผู้สนใจรายนี้เปิดโครงการไม่ได้ในตอนนี้ (อาจถูกปิดรายการหรือเปลี่ยนผู้ดูแลแล้ว) กรุณาตรวจที่หน้าผู้สนใจ" },
  { codes: ["active_project_required"], fix: "lead-project", message: "โครงการที่เลือกไม่ได้เปิดอยู่แล้ว (อาจถูกยกเลิก) กรุณาเปิดโครงการใหม่จากหน้าผู้สนใจ" },
  { codes: ["active_unit_required"], message: "บ้านหรือแปลงที่เลือกไม่ว่างแล้วหรือถูกปิดใช้งาน กรุณาเลือกบ้านหรือแปลงอื่น" },
  { codes: ["invalid_money", "invalid_payment", "invalid_design_credit", "credit_exceeds_contract", "credit_exceeds_available_money"], message: badData },
  { codes: ["signed_amendment_required"], fix: "task:amend", message: "สัญญาลงนามแล้ว แก้ข้อมูลนี้ตรงๆ ไม่ได้ ให้บันทึกข้อตกลงแก้ไขสัญญา" },
  { codes: ["contact_change_unavailable"], message: "แก้ที่อยู่และเบอร์โทรแบบนี้ได้เฉพาะโครงการที่ลงนามสัญญาแล้ว และยังไม่ถูกยกเลิก" },
  { codes: ["contact_reason_required"], message: "ใส่เหตุผลที่แก้ที่อยู่หรือเบอร์โทร" },
  { codes: ["contact_unchanged"], message: "ที่อยู่และเบอร์โทรยังเหมือนเดิม แก้อย่างน้อยหนึ่งอย่างก่อนบันทึก" },
  { codes: ["invalid_case_input", "invalid_customer_snapshot"], message: "ข้อมูลลูกค้าหรือรายละเอียดงานไม่ถูกต้อง กรุณาตรวจทุกช่องแล้วบันทึกใหม่" },
  { codes: ["invalid_development_location"], message: "ที่ตั้งโครงการไม่ถูกต้อง แต่ละช่องยาวได้ไม่เกิน 200 ตัวอักษร" },
  { codes: ["discount_exceeds_price"], message: "ส่วนลดมากกว่าราคา กรุณาลดส่วนลดหรือตรวจราคาอีกครั้ง" },
  { codes: ["contract_price_bound_to_quotation"], message: "ราคาผูกกับใบเสนอราคาที่ใช้ทำสัญญาแล้ว กรุณาแก้ผ่านร่างสัญญาและเลือกฉบับที่ลูกค้ายอมรับ" },
  { codes: ["active_responsible_required"], message: "ผู้รับผิดชอบที่เลือกต้องเป็นพนักงานที่ยังใช้งานอยู่ กรุณาเลือกคนอื่น" },
  { codes: ["stock_scope_all_only"], message: "สิทธิ์งานสต็อกตั้งได้เฉพาะขอบเขตทั้งหมด ไม่มีตัวเลือกเฉพาะของตน" },
  { codes: ["website_scope_all_only"], message: "สิทธิ์จัดการเว็บไซต์ตั้งได้เฉพาะขอบเขตทั้งหมด ไม่มีตัวเลือกเฉพาะของตน" },
  { codes: ["invalid_job_title"], message: "ตำแหน่งที่เลือกไม่ถูกต้อง กรุณาเลือกใหม่จากรายการ" },
  { codes: ["invalid_site_name"], message: "กรุณาระบุชื่อไซต์หรือแปลง (ไม่เกิน 200 ตัวอักษร) ไม่ต้องใช้ชื่อลูกค้า" },
  { codes: ["invalid_location"], message: "ที่ตั้งยาวเกินไป กรุณาย่อให้ไม่เกิน 500 ตัวอักษร" },
  { codes: ["invalid_plot"], message: "แปลงที่เลือกไม่ถูกต้อง หรือชื่อแปลงว่างหรือยาวเกิน 100 ตัวอักษร กรุณาตรวจแล้วบันทึกอีกครั้ง" },
  { codes: ["duplicate_house_model_code"], message: "รหัสนี้มีอยู่แล้วในแบรนด์เดียวกัน (ตัวพิมพ์เล็กใหญ่ถือว่าเหมือนกัน) กรุณาใช้รหัสอื่น" },
  { codes: ["invalid_house_model_code"], message: "รหัสแบบบ้านใช้ได้เฉพาะตัวอักษรอังกฤษ ตัวเลข และ - (ไม่มีเว้นวรรค)" },
  { codes: ["unit_house_model_invalid"], message: "แบบบ้านที่เลือกใช้ไม่ได้ ต้องเป็นแบบบ้านของธาราวิลล์ที่เปิดใช้งานอยู่ กรุณาโหลดหน้าใหม่แล้วเลือกอีกครั้ง" },
  { codes: ["web_target_unavailable"], message: "ไม่พบแบบบ้านหรือโครงการนี้แล้ว กรุณาโหลดหน้าใหม่" },
  { codes: ["invalid_web_content"], message: "ข้อมูลหน้าเว็บไม่ถูกต้อง: คำโปรยไม่เกิน 200 ตัวอักษร คำบรรยายไม่เกิน 5,000 จุดเด่นไม่เกิน 20 ข้อ สิ่งอำนวยความสะดวกไม่เกิน 30 ข้อ (ข้อละไม่เกิน 200) ราคามากกว่า 0 และลิงก์แผนที่ขึ้นต้นด้วย https://" },
  { codes: ["invalid_web_slug"], message: "ลิงก์ (slug) ใช้ได้เฉพาะตัวอักษรอังกฤษพิมพ์เล็ก ตัวเลข และ - คั่นคำ ไม่เกิน 80 ตัวอักษร" },
  { codes: ["duplicate_web_slug"], message: "ลิงก์ (slug) นี้มีโครงการอื่นใช้แล้ว กรุณาตั้งใหม่" },
  { codes: ["invalid_web_image"], message: "รูปภาพบางรูปใช้ไม่ได้ (ยังอัปโหลดไม่เสร็จ ประเภทไม่ถูกต้อง หรือเกิน 40 รูป) กรุณาเอาออกแล้วอัปโหลดใหม่" },
  { codes: ["house_model_code_locked"], message: "แบรนด์และรหัสแบบบ้านแก้ไม่ได้แล้ว เพราะเคยเผยแพร่บนเว็บ ถ้าลงผิดให้ลบหรือปิดใช้งานแบบนี้แล้วสร้างแบบบ้านใหม่" },
  { codes: ["house_model_in_use"], message: "ลบไม่ได้ เพราะมีบ้าน/แปลงหรืองานขายใช้แบบบ้านนี้อยู่ กรุณาเอาออกจากรายการเหล่านั้นก่อน หรือปิดใช้งานแบบบ้านแทน" },
  { codes: ["house_model_has_web_page"], message: "ลบไม่ได้ เพราะแบบบ้านนี้มีหน้าเว็บแล้ว กรุณาให้ผู้ที่มีสิทธิ์จัดการเว็บไซต์เป็นคนลบ" },
  { codes: ["duplicate_plot_name"], message: "โครงการนี้มีแปลงชื่อนี้อยู่แล้ว (ไม่สนตัวพิมพ์ใหญ่เล็กและช่องว่าง) กรุณาใช้ชื่ออื่น" },
  { codes: ["invalid_product"], message: "กรุณาระบุชื่อสินค้า (ไม่เกิน 200 ตัวอักษร) แล้วบันทึกอีกครั้ง" },
  { codes: ["invalid_qty_decimals"], message: "ทศนิยมของจำนวนต้องเป็น 0 ถึง 3 ตำแหน่ง กรุณาตรวจแล้วบันทึกอีกครั้ง" },
  { codes: ["invalid_product_unit"], message: "หน่วยที่เลือกไม่มีหรือถูกปิดใช้งานแล้ว กรุณาเลือกหน่วยที่ใช้งานอยู่" },
  { codes: ["invalid_supplier"], message: "กรุณาระบุชื่อผู้ขาย และตรวจความยาวของเลขผู้เสียภาษี ผู้ติดต่อ โทร และที่อยู่ แล้วบันทึกอีกครั้ง" },
  { codes: ["duplicate_unit_label", "duplicate_expense_category"], message: "มีชื่อนี้อยู่แล้ว (ไม่สนตัวพิมพ์ใหญ่เล็กและช่องว่าง) กรุณาใช้ชื่ออื่น หรือเปิดใช้รายการเดิม" },
  { codes: ["invalid_unit_label"], message: "กรุณาระบุชื่อหน่วย (ไม่เกิน 50 ตัวอักษร) แล้วบันทึกอีกครั้ง" },
  { codes: ["invalid_expense_category"], message: "หมวดค่าใช้จ่ายไม่ถูกต้องหรือถูกปิดใช้งานแล้ว กรุณาเลือกหมวดที่ใช้งานอยู่ (ชื่อหมวดไม่เกิน 100 ตัวอักษร)" },
  { codes: ["cutover_locked"], message: "วันสลับระบบล็อกแล้ว เพราะยืนยันยอดยกมาหรือบิลซื้อไปแล้ว เปลี่ยนไม่ได้" },
  { codes: ["invalid_cutover"], message: "กรุณาเลือกวันสลับระบบ" },
  { codes: ["invalid_vat_rate"], message: "อัตรา VAT ต้องอยู่ระหว่าง 0 ถึง 100 เปอร์เซ็นต์" },
  { codes: ["opening_draft_exists"], message: "มียอดยกมาฉบับร่างอยู่แล้ว กรุณาเปิดหน้ายอดยกมาใหม่แล้วแก้ฉบับร่างนั้น" },
  { codes: ["opening_not_draft"], message: "ยอดยกมาชุดนี้ยืนยันแล้ว แก้ไม่ได้ กรุณาเปิดหน้ายอดยกมาใหม่" },
  { codes: ["opening_unavailable"], message: "ไม่พบยอดยกมาที่เลือก กรุณาเปิดหน้ายอดยกมาใหม่แล้วลองอีกครั้ง" },
  { codes: ["invalid_opening_lines"], message: "รายการยอดยกมาไม่ถูกต้อง กรุณาโหลดหน้าใหม่แล้วลองอีกครั้ง" },
  { codes: ["invalid_opening_product"], message: "สินค้าในรายการไม่มีหรือถูกปิดใช้งานแล้ว กรุณาลบรายการนั้นหรือเลือกสินค้าอื่น" },
  { codes: ["duplicate_opening_product"], message: "สินค้าเดียวกันอยู่ในรายการมากกว่าหนึ่งบรรทัด กรุณารวมเป็นบรรทัดเดียว" },
  { codes: ["invalid_quantity"], message: "จำนวนต้องมากกว่า 0 และมีทศนิยมไม่เกินที่สินค้ากำหนด" },
  { codes: ["cutover_required"], message: "ยังไม่ได้ตั้งวันสลับระบบ กรุณาตั้งที่หน้าตั้งค่าสต็อกก่อนยืนยันยอดยกมา" },
  { codes: ["missing_cost"], message: "ยังมีรายการที่ไม่มีมูลค่าก่อน VAT กรุณาใส่ให้ครบก่อนยืนยัน" },
  { codes: ["opening_exists"], message: "มียอดยกมาที่ยืนยันแล้ว กรุณาเปิดหน้ายอดยกมาใหม่ แล้วใช้ \u201cนับใหม่แทนชุดนี้\u201d" },
  { codes: ["invalid_reason"], message: "กรุณาระบุเหตุผล 1 ถึง 500 ตัวอักษร" },
  { codes: ["invalid_replacement"], message: "ยังไม่มียอดยกมาที่ต้องแทนที่ กรุณาเปิดหน้ายอดยกมาใหม่แล้วลองอีกครั้ง" },
  { codes: ["invalid_bill"], message: "หัวบิลยังไม่ครบ กรุณาเลือกผู้ขาย ใส่เลขที่บิล วันที่ และเลือก VAT ก่อนยืนยัน" },
  { codes: ["invalid_bill_lines"], message: "รายการในบิลไม่ถูกต้อง กรุณาโหลดหน้าใหม่แล้วลองอีกครั้ง" },
  { codes: ["invalid_bill_supplier"], message: "ผู้ขายที่เลือกไม่มีหรือถูกปิดใช้งานแล้ว กรุณาเลือกผู้ขายที่ใช้งานอยู่" },
  { codes: ["invalid_supplier_bill_no"], message: "เลขที่บิลของผู้ขายต้องมี 1 ถึง 100 ตัวอักษร และไม่ใช่เครื่องหมายหรือช่องว่างล้วน" },
  { codes: ["invalid_bill_date"], message: "วันที่บิลไม่ถูกต้อง และห้ามเป็นวันในอนาคต" },
  { codes: ["invalid_vat_mode"], message: "กรุณาเลือก VAT ในบิลให้ถูกต้อง" },
  { codes: ["invalid_bill_product"], message: "สินค้าในบิลไม่มีหรือถูกปิดใช้งานแล้ว กรุณาเลือกสินค้าอื่นหรือลบบรรทัดนั้น" },
  { codes: ["duplicate_discount"], message: "ส่วนลดมีได้บรรทัดเดียวต่อปลายทาง กรุณารวมส่วนลดของปลายทางเดียวกันเป็นบรรทัดเดียว" },
  { codes: ["bill_not_draft"], message: "บิลนี้ยืนยันแล้ว แก้ไขหรือลบไม่ได้ กรุณาเปิดรายการบิลใหม่" },
  { codes: ["bill_unavailable"], message: "ไม่พบบิลที่เลือก หรือถูกลบไปแล้ว กรุณาเปิดรายการบิลใหม่" },
  { codes: ["opening_required"], message: "ต้องให้ผู้บริหารยืนยันยอดยกมาก่อน จึงจะรับของเข้าคลังหรือเบิกของได้" },
  { codes: ["empty_bill"], message: "บิลยังไม่มีรายการ กรุณาเพิ่มรายการก่อนยืนยัน" },
  { codes: ["duplicate_supplier_bill"], message: "เลขที่บิลนี้เคยบันทึกแล้วจากผู้ขายเดียวกัน กรุณาตรวจ ถ้าไม่ใช่บิลเดียวกันให้ติ๊ก \u201cตรวจแล้ว ไม่ใช่บิลเดียวกัน\u201d" },
  { codes: ["invalid_override"], message: "นับบรรทัดเข้าคลังไม่ได้ เพราะบรรทัดนี้ไม่ได้ถูกยกเว้น กรุณาโหลดหน้าใหม่แล้วตรวจอีกครั้ง" },
  { codes: ["vat_mismatch"], message: "VAT ที่คำนวณไม่ตรงกับ VAT ตามบิลเกิน 1 บาท กรุณาตรวจจำนวน ราคา และ VAT ตามบิลอีกครั้ง" },
  { codes: ["product_unit_locked"], message: "สินค้านี้มีของเข้าคลังแล้ว เปลี่ยนหน่วยไม่ได้" },
  { codes: ["qty_decimals_locked"], message: "สินค้านี้มีจำนวนที่ใช้ทศนิยมมากกว่าที่ตั้งไว้แล้ว ลดตำแหน่งทศนิยมไม่ได้" },
  { codes: ["catalog_item_unavailable"], message: "ไม่พบรายการที่เลือก กรุณาเปิดหน้ารายการใหม่แล้วลองอีกครั้ง" },
  { codes: ["invalid_kind", "invalid_legacy_filter"], message: "ตัวเลือกของรายการจากระบบเก่าไม่ถูกต้อง กรุณาเปิดหน้ารายการใหม่แล้วลองอีกครั้ง" },
  { codes: ["invalid_legacy_selection"], message: "เลือกรายการได้ครั้งละ 1 ถึง 200 รายการ" },
  { codes: ["legacy_item_unavailable"], message: "ไม่พบรายการจากระบบเก่าที่เลือก กรุณาเปิดหน้ารายการใหม่แล้วลองอีกครั้ง" },
  { codes: ["duplicate_in_group"], message: "รายการที่เลือกมีชื่อซ้ำกัน เอามาได้ทีละแบบเดียวต่อชื่อ กรุณาเลือกเพียงแบบเดียวในแต่ละกลุ่มชื่อซ้ำ" },
  { codes: ["group_already_imported"], message: "ชื่อนี้มีแบบที่เอามาแล้ว เอามาซ้ำไม่ได้ ถ้าจะแก้ให้แก้ที่สินค้าที่เอามาแล้ว" },
  { codes: ["legacy_already_imported"], message: "รายการนี้เอามาแล้ว ถ้าไม่ใช้แล้วให้ปิดใช้งานที่หน้าสินค้าและผู้ขาย" },
  { codes: ["legacy_unit_inactive"], message: "หน่วยของสินค้านี้ถูกปิดใช้งานอยู่ ให้ผู้บริหารเปิดใช้งานหน่วยก่อนจึงจะเอามาได้" },
  { codes: ["project_cancelled"], message: "โครงการนี้ถูกยกเลิกแล้ว แก้ไขหรือบันทึกรายการเพิ่มไม่ได้" },
  { codes: ["project_unavailable", "plot_unavailable"], message: "ไม่พบโครงการหรือแปลงนี้ หรือบัญชีของคุณไม่มีสิทธิ์เปิดดู กรุณากลับไปที่รายการโครงการ" },
  { codes: ["development_unavailable", "unit_unavailable", "house_model_unavailable"], message: "ไม่พบหมู่บ้านหรือบ้าน/แปลงนี้ หรือถูกลบไปแล้ว กรุณาเปิดหน้าจัดการใหม่" },
  { codes: ["unit_development_immutable"], message: "บ้าน/แปลงที่ผูกกับหมู่บ้านแล้วย้ายหมู่บ้านไม่ได้ ให้สร้างบ้าน/แปลงใหม่แทน" },
  { codes: ["issuer_configuration_required"], fix: "issuer", message: `ยังไม่ได้ตั้งค่าบริษัทผู้ออกเอกสาร จึงออกเอกสารไม่ได้ ${askExecutive}` },
  { codes: ["approved_contract_text_required"], fix: "issuer", message: `ยังไม่ได้บันทึกข้อความสัญญาของบริษัท จึงทำสัญญาไม่ได้ ${askExecutive}` },
  { codes: ["invalid_issuer"], message: "ข้อมูลบริษัทผู้ออกเอกสารไม่ครบหรือไม่ถูกต้อง กรุณาตรวจชื่อ ที่อยู่ และเลขผู้เสียภาษี" },
  { codes: ["evidence_required"], message: "กรุณาแนบหลักฐานก่อนบันทึก" },
  { codes: ["bill_reversed"], message: "บิลนี้ถูกยกเลิกแล้ว แนบหรือเอารูปบิลออกไม่ได้" },
  { codes: ["file_already_attached"], message: "ไฟล์นี้แนบกับบิลไว้แล้ว กรุณาโหลดหน้าใหม่" },
  { codes: ["file_unavailable"], message: "ไม่พบไฟล์ที่เลือก หรือบัญชีของคุณไม่มีสิทธิ์ กรุณาโหลดหน้าใหม่" },
  { codes: ["file_already_detached"], message: "ไฟล์นี้ถูกเอาออกจากบิลไปแล้ว กรุณาโหลดหน้าใหม่" },
  { codes: ["insufficient_stock"], message: "ของในคลังไม่พอสำหรับบางรายการ กรุณาลดจำนวนหรือเลือกล็อตอื่น หรือบันทึกบิลซื้อเข้าคลังก่อน (ระบบไม่ให้ยอดติดลบ)" },
  { codes: ["duplicate_product"], message: "สินค้าเดียวกันอยู่ในใบเบิกมากกว่าหนึ่งบรรทัด กรุณารวมเป็นบรรทัดเดียว" },
  { codes: ["invalid_lot"], message: "ล็อตที่เลือกไม่ใช่ของสินค้านี้หรือไม่มีของเหลือแล้ว กรุณาโหลดหน้าใหม่แล้วเลือกล็อตอีกครั้ง" },
  { codes: ["invalid_note"], message: "หมายเหตุยาวเกิน 500 ตัวอักษร กรุณาย่อให้สั้นลง" },
  { codes: ["invalid_issue_lines"], message: "ใบเบิกต้องมีสินค้า 1 ถึง 100 รายการ กรุณาตรวจรายการแล้วลองอีกครั้ง" },
  { codes: ["invalid_issue_product"], message: "สินค้าในใบเบิกไม่มีหรือถูกปิดใช้งานแล้ว กรุณาลบรายการนั้นหรือเลือกสินค้าอื่น" },
  { codes: ["dependent_issues"], message: "มีใบเบิกที่เบิกของจากล็อตของเอกสารนี้ไปแล้ว ทำต่อไม่ได้ ต้องยกเลิกใบเบิกเหล่านั้นก่อน แล้วค่อยยกเลิกหรือนับยอดใหม่" },
  { codes: ["duplicate_project_payment"], message: "มีรายจ่ายของผู้รับ วันที่เบิก และยอดเดียวกันในโครงการนี้แล้ว กรุณาตรวจ ถ้าเป็นคนละรายการให้ติ๊กยืนยันแล้วบันทึกอีกครั้ง" },
  { codes: ["invalid_payment"], message: "กรุณาตรวจผู้รับเงิน (ไม่เกิน 200 ตัวอักษร) รายละเอียด (ไม่เกิน 500 ตัวอักษร) จำนวนเงินที่ต้องมากกว่า 0 และบริษัทในบิลภาษี" },
  { codes: ["invalid_payment_date"], message: "กรุณาระบุวันที่เบิกและวันที่จ่าย ไม่เกินวันนี้" },
  { codes: ["payment_already_settled"], message: "รายการนี้บันทึกว่าจ่ายแล้วไปก่อนหน้านี้ กรุณาโหลดหน้าใหม่" },
  { codes: ["payment_unavailable"], message: "ไม่พบรายจ่ายที่เลือก กรุณาโหลดหน้าใหม่" },
  { codes: ["payment_reversed"], message: "รายจ่ายนี้ถูกยกเลิกแล้ว แนบหรือเอาหลักฐานออกไม่ได้" },
  { codes: ["invalid_project_cost_info"], message: "กรุณาเลือกประเภทโครงการ โครงการจัดสรรต้องเลือกบริษัท (ตอนนี้เลือกได้เฉพาะบ้านคุณภาพ)" },
  { codes: ["invalid_account_code"], message: "รหัสบัญชีต้องเป็นตัวเลข 5 หลัก ต่อท้ายด้วยขีดและเลขได้ เช่น 51043-1" },
  { codes: ["duplicate_account_code"], message: "มีรหัสบัญชีนี้อยู่แล้ว กรุณาใช้รหัสอื่น หรือเลือกประเภทย่อยเดิม" },
  { codes: ["already_reversed"], message: "เอกสารนี้ถูกยกเลิกไปแล้ว กรุณาโหลดหน้าใหม่" },
  { codes: ["auto_slip_with_bill"], message: "ใบเบิกอัตโนมัติยกเลิกเดี่ยวๆ ไม่ได้ ต้องยกเลิกที่บิลซื้อ ใบเบิกจะถูกยกเลิกพร้อมกัน" },
  { codes: ["bill_not_confirmed"], message: "บิลนี้ยังเป็นร่าง จึงยกเลิกไม่ได้ ถ้าไม่ใช้แล้วให้ลบร่างแทน" },
  { codes: ["opening_not_confirmed"], message: "ยอดยกมาชุดนี้ยังไม่ได้ยืนยัน จึงยกเลิกไม่ได้" },
  { codes: ["reversal_exceeds_lot"], message: "ยกเลิกไม่ได้ เพราะจำนวนหรือมูลค่าที่คืนจะเกินยอดของล็อต ข้อมูลคลังไม่ตรงกับใบเบิก กรุณาแจ้งผู้ดูแลระบบ" },
  { codes: ["slip_unavailable"], message: "ไม่พบใบเบิกที่เลือก กรุณากลับไปที่หน้าของในคลัง" },
  { codes: ["invalid_area"], message: "กรอกพื้นที่ใช้สอยจริงมากกว่า 0 ตร.ม. และทศนิยมไม่เกิน 3 ตำแหน่ง" },
  { codes: ["design_plan_required"], fix: "task:design", message: "กรุณาบันทึกแพ็กเกจค่าออกแบบก่อนออกใบแจ้งชำระ" },
  { codes: ["design_billing_locked"], fix: "tab:design",
    message: "แพ็กเกจถูกล็อก กรุณายกเลิกบิลที่ยังไม่รับเงินทั้งหมดก่อนแก้ หากมีเงินรอยืนยันหรือเคยรับเงินจริงแล้วจะเปลี่ยนแพ็กเกจไม่ได้" },
  { codes: ["legacy_design_review_required"], message: "มีรายการรับค่าออกแบบเดิมที่ยังไม่ได้ผูกบิล กรุณาตรวจประวัติรับเงินก่อนดำเนินการ" },
  { codes: ["design_payment_pending"], fix: "tab:design", message: "มีรายการค่าออกแบบรอยืนยันแล้ว กรุณาตรวจหรือถอนรายการเดิมก่อน" },
  { codes: ["design_invoice_already_issued", "invoice_already_issued"], message: "งวดนี้มีใบแจ้งชำระแล้ว กรุณาเปิดรายการล่าสุด" },
  { codes: ["design_invoice_zero_amount"], message: "งวดนี้ไม่มียอดเรียกเก็บ จึงไม่ต้องออกบิล" },
  { codes: ["design_invoice_required"], fix: "tab:design", message: "กรุณาออกใบแจ้งชำระค่าออกแบบ แล้วบันทึกเงินเข้าจากบิลรายงวด" },
  { codes: ["design_invoice_has_payment", "design_invoice_already_paid"], message: "บิลนี้มีเงินรอยืนยันหรือเคยรับเงินจริงแล้ว จึงยกเลิกหรือรับซ้ำไม่ได้" },
  { codes: ["design_bill_full_amount_required", "design_bill_amount_locked"], message: "ค่าออกแบบรับเต็มยอดบิลครั้งเดียว ไม่รองรับการแก้ยอดหรือแบ่งจ่าย" },
  { codes: ["design_invoice_unavailable", "design_payment_unavailable", "invalid_design_invoice"], message: "รายการนี้ยังดำเนินการไม่ได้ กรุณาตรวจสถานะบิลและเงื่อนไขค่าออกแบบในสัญญา" },
  { codes: ["case_cancelled"], message: "งานนี้ถูกยกเลิกแล้ว จึงรับเงินเพิ่มไม่ได้" },
  { codes: ["invoice_unavailable"], message: "ไม่พบใบแจ้งชำระนี้ หรือสถานะเปลี่ยนแล้ว กรุณาเปิดหน้าใหม่" },
  { codes: ["payment_exceeds_outstanding"], message: "ยอดรับมากกว่ายอดค้างชำระของงวดนี้ กรุณาตรวจยอดที่รับ" },
  { codes: ["payment_exceeds_agreed_total"], message: "ยอดรับเกินยอดที่ตกลงไว้ หรือยังไม่ได้บันทึกยอดตามข้อตกลงฉบับปัจจุบัน" },
  { codes: ["confirmed_reservation_required"], fix: "task:reserve", message: "ต้องทำสัญญาจองก่อน จึงรับเงินจองได้" },
  { codes: ["payment_already_processed", "payment_not_pending", "payment_no_longer_current", "receipt_already_replaced_or_cancelled"],
    message: "รายการนี้ถูกดำเนินการไปแล้วหรือสถานะเปลี่ยนแล้ว กรุณาเปิดหน้าใหม่เพื่อดูรายการล่าสุด" },
  { codes: ["actual_funds_confirmation_required"], message: "กรุณาติ๊กยืนยันว่าเงินเข้าบัญชีจริงแล้วก่อนยืนยันรับเงิน" },
  { codes: ["confirmed_payment_immutable"], fix: "tab:money", message: "รายการรับเงินที่ยืนยันแล้วแก้ไขตรงๆ ไม่ได้ หากบันทึกผิดให้แก้ที่ใบเสร็จ หรือขอคืนเงิน" },
  { codes: ["payment_withdrawal_reason_required"], message: "กรุณาระบุเหตุผลที่ถอนรายการรับเงินก่อนบันทึก" },
  { codes: ["invalid_receipt_correction"], message: "ข้อมูลที่แก้ใบเสร็จไม่ถูกต้อง กรุณาตรวจยอด วันที่ และเหตุผล" },
  { codes: ["resolve_pending_design_refund", "resolve_pending_booking_refund"], fix: "tab:money",
    message: "มีคำขอคืนเงินค้างอยู่ กรุณาดำเนินการคืนเงินให้เรียบร้อยก่อน แล้วค่อยทำรายการนี้" },
  { codes: ["quotation_not_offered"], fix: "tab:quotation", message: "ใบเสนอราคาฉบับนี้ไม่ได้อยู่ในสถานะรอลูกค้ายอมรับแล้ว กรุณาเปิดหน้าใบเสนอราคาใหม่" },
  { codes: ["positive_quotation_price_required"], message: "กรุณาระบุราคาในใบเสนอราคาฉบับใหม่ก่อนยืนยันว่าลูกค้ายอมรับ" },
  { codes: ["quotation_unavailable", "invalid_quotation", "invalid_quotation_scope", "invalid_quotation_paper"], fix: "tab:quotation",
    message: "ข้อมูลใบเสนอราคาไม่ครบหรือไม่ถูกต้อง กรุณาตรวจรายการ ราคา และข้อมูลลูกค้าในใบเสนอราคาแล้วบันทึกใหม่" },
  { codes: ["invalid_quotation_house"], fix: "task:design",
    message: "ข้อมูลบ้านยังไม่ครบ (รุ่น จำนวนชั้น ห้องนอน ห้องน้ำ และพื้นที่ใช้สอย) กรุณากรอกความต้องการบ้านให้ครบก่อนออกใบเสนอราคา" },
  { codes: ["accepted_quotation_required"], fix: "tab:quotation", message: "ต้องบันทึกว่าลูกค้ายอมรับใบเสนอราคาก่อน จึงทำสัญญาได้" },
  { codes: ["contract_unavailable", "contract_not_draft", "live_contract_exists"], fix: "tab:contract",
    message: "ร่างสัญญานี้ไม่อยู่ในสถานะที่ทำรายการได้ (อาจมีสัญญาฉบับใช้งานอยู่แล้ว) กรุณาเปิดหน้าสัญญาใหม่" },
  { codes: ["invalid_schedule", "invalid_progress"], message: "ตรวจเปอร์เซ็นต์ของงวดและความคืบหน้างานให้ถูกต้องก่อนบันทึก" },
  { codes: ["schedule_must_total_100_percent"], message: "เปอร์เซ็นต์ของทุกงวดต้องรวมกันได้ 100%" },
  { codes: ["contract_not_awaiting_signature"], fix: "tab:contract", message: "สัญญาฉบับนี้ไม่ได้อยู่ในสถานะรอลงนามแล้ว กรุณาเปิดหน้าสัญญาใหม่" },
  { codes: ["contract_quotation_changed", "contract_schedule_changed"], message: "ข้อมูลสัญญาไม่ตรงกับใบเสนอราคาหรืองวด กรุณาปลดล็อกและตรวจร่างอีกครั้ง" },
  { codes: ["credit_changed_prepare_new_contract"], message: "ยอดเครดิตค่าออกแบบเปลี่ยน กรุณาปลดล็อก ตรวจร่าง และล็อกสัญญาใหม่ก่อนลงนาม" },
  { codes: ["credit_allocation_failed", "refund_allocation_failed"], message: "แบ่งยอดเงินไม่สำเร็จ กรุณาเปิดหน้าใหม่แล้วตรวจยอดอีกครั้ง" },
  { codes: ["signed_contract_required"], fix: "tab:contract", message: "ต้องบันทึกลงนามสัญญาก่อน จึงทำรายการนี้ได้" },
  { codes: ["customer_acceptance_required"], fix: "tab:money", message: "ต้องบันทึกผลตรวจรับงานของงวดนี้ก่อน จึงออกใบแจ้งชำระได้" },
  { codes: ["inspection_and_acceptance_required"], message: "กรุณาติ๊กว่าตรวจงานแล้วและลูกค้ายอมรับ พร้อมบันทึกหมายเหตุก่อนบันทึกผลตรวจรับ" },
  { codes: ["invalid_acceptance_date"], message: "ระบุวันที่ตรวจรับจริงที่ไม่เกินวันนี้ก่อนบันทึก" },
  { codes: ["acceptance_due_date_required"], message: "วันครบกำหนดต้องตรงกับวันที่ตรวจรับจริงบวก 30 วัน กรุณาเปิดบิลจากงวดล่าสุด" },
  { codes: ["complete_contract_draft_required"], message: "กรุณากลับไปแก้ร่างและกรอกชื่อผู้ลงนาม โทรศัพท์ สถานที่ก่อสร้าง และวันเริ่มสัญญาให้ครบก่อนล็อก" },
  { codes: ["contract_clauses_required"], message: "เพิ่มข้อสัญญาอย่างน้อย 1 ข้อในร่างก่อนล็อกสัญญา" },
  { codes: ["contract_draft_outdated"], message: "ร่างนี้ยังมีข้อสัญญามาตรฐานแบบเดิม เปิดแก้แล้วบันทึกร่างอีกครั้งก่อนล็อก" },
  { codes: ["complete_contract_paper_required"], message: "กรอกข้อมูลคู่สัญญาและระยะเวลาก่อสร้างให้ครบก่อนออกเลขสัญญา" },
  { codes: ["invalid_contract_paper", "invalid_contract_draft", "invalid_contract_customer"], message: "ตรวจข้อมูลคู่สัญญา วันที่ และข้อตกลงเพิ่มเติม" },
  { codes: ["invalid_contract_additional_terms"], message: "ข้อตกลงเพิ่มเติมต้องเป็นข้อความไม่เกิน 10,000 ตัวอักษร" },
  { codes: ["refund_exceeds_available_money"], message: "ยอดคืนเกินเงินที่รับไว้และยังคืนได้ กรุณาตรวจยอดคืน" },
  { codes: ["refund_exceeds_signed_closeout"], message: "ยอดคืนเกินยอดค้างคืนตามข้อตกลงปิดงาน" },
  { codes: ["invalid_refund_decision"], message: "กรุณาเลือกผลพิจารณาคำขอคืนเงินและระบุเหตุผลให้ครบ" },
  { codes: ["independent_refund_approval_required"], message: "ผู้ขอคืนเงินอนุมัติคำขอของตัวเองไม่ได้ กรุณาให้ผู้บริหารหรือผู้มีสิทธิ์อนุมัติคนอื่นพิจารณาแทน" },
  { codes: ["approved_actual_refund_required"], fix: "tab:money", message: "คำขอคืนเงินนี้ยังไม่ได้รับอนุมัติ กรุณาให้ผู้มีสิทธิ์อนุมัติก่อนบันทึกจ่ายคืน" },
  { codes: ["credit_amendment_required_before_refund"], fix: "task:amend", message: "ต้องบันทึกข้อตกลงแก้ไขสัญญาเรื่องเครดิตก่อน จึงจ่ายคืนเงินได้" },
  { codes: ["invalid_amendment", "invalid_amendment_row"], message: "ข้อมูลข้อตกลงแก้ไขสัญญาไม่ถูกต้อง กรุณาตรวจยอดทุกงวดแล้วบันทึกใหม่" },
  { codes: ["all_active_instalments_required"], message: "ต้องกรอกยอดของทุกงวดที่ยังใช้งานอยู่ให้ครบ" },
  { codes: ["instalment_unavailable"], message: "ไม่พบงวดนี้ หรืองวดถูกเปลี่ยนแล้ว กรุณาเปิดหน้าใหม่" },
  { codes: ["invalid_closeout"], message: "ข้อมูลปิดงานไม่ถูกต้อง กรุณาตรวจยอดเงินที่เก็บไว้และเหตุผลแล้วบันทึกใหม่" },
  { codes: ["closeout_conflicts_with_pending_refunds"], fix: "tab:money", message: "ยังมีคำขอคืนเงินค้างอยู่ กรุณาพิจารณาหรือจ่ายคืนให้เสร็จก่อนปิดงาน" },
  { codes: ["sales_closeout_required"], fix: "task:close", message: "ยกเลิกโครงการนี้ไม่ได้ เพราะงานขายของโครงการยังไม่ปิดงาน กรุณาบันทึกข้อตกลงปิดงานของงานขายก่อน" },
  { codes: ["reservation_unavailable", "active_reservation_required"], message: "ไม่พบการจองแปลงที่ใช้งานอยู่ หรือสถานะเปลี่ยนแล้ว กรุณาเปิดหน้าใหม่" },
  { codes: ["cancel_before_release"], fix: "task:close", message: "ต้องบันทึกปิดงานก่อน จึงปล่อยแปลงได้" },
  { codes: ["summary_unavailable", "property_contract_unavailable"], message: "ไม่พบสรุปการจองหรือสัญญาจะซื้อจะขายนี้ หรือสถานะเปลี่ยนแล้ว กรุณาเปิดหน้าใหม่" },
  { codes: ["invalid_summary_terms", "invalid_downpayment_count", "booking_credit_exceeds_agreement"], message: "เงื่อนไขการจองหรืองวดดาวน์ไม่ถูกต้อง กรุณาตรวจยอดและจำนวนงวดแล้วบันทึกใหม่" },
  { codes: ["invalid_contract_form"], message: "ข้อมูลบนสัญญาไม่ถูกต้อง กรุณาตรวจวันที่ทำสัญญาและเนื้อที่ดิน" },
  { codes: ["contract_print_required"], message: "มีข้อมูลที่แก้หลังพิมพ์ หรือยังไม่เคยพิมพ์สัญญานี้ กรุณาเปิดหน้าใหม่ แล้วพิมพ์และให้ลงนามใหม่ก่อนบันทึก" },
  { codes: ["contract_date_in_future"], message: "ยังไม่ถึงวันที่ทำสัญญาที่พิมพ์ไว้ บันทึกสัญญาที่ลงนามแล้วได้ตั้งแต่วันนั้นเป็นต้นไป" },
  { codes: ["current_summary_required"], message: "สรุปการจองไม่ตรงกับแปลงหรือราคาปัจจุบัน กรุณาบันทึกสรุปการจองใหม่" },
  { codes: ["current_booking_contract_required"], fix: "task:reserve", message: "ต้องมีสัญญาจองที่ตรงกับแปลงและราคาปัจจุบันก่อน จึงบันทึกสัญญาจะซื้อจะขายได้" },
  { codes: ["full_booking_money_required"], fix: "tab:money", message: "ต้องรับเงินจองครบตามสรุปการจองก่อน จึงบันทึกสัญญาจะซื้อจะขายได้" },
  { codes: ["transfer_already_recorded"], message: "บันทึกวันโอนแล้ว จึงยกเลิก เปลี่ยนแปลง หรือแก้ไขสัญญาไม่ได้" },
  { codes: ["house_not_finished"], message: "บ้านยังไม่เสร็จ ตั้งแปลงนี้เป็นบ้านสร้างเสร็จแล้วก่อน จึงบันทึกวันโอนและส่งมอบได้" },
  { codes: ["invalid_payment_correction"], message: "ข้อมูลที่แก้ยอดรับไม่ถูกต้อง กรุณาตรวจยอด เหตุผล และหลักฐาน" },
  { codes: ["correction_conflicts_with_credit_or_refund"], message: "แก้ยอดนี้ไม่ได้ เพราะเงินบางส่วนถูกใช้เป็นเครดิตหรือคืนเงินไปแล้ว" },
  { codes: ["correction_exceeds_outstanding"], message: "ยอดใหม่มากกว่ายอดค้างของใบแจ้งชำระ กรุณาตรวจยอด" },
  { codes: ["payment_exceeds_down_plan"], message: "ยอดรับมากกว่าดาวน์ที่ยังไม่ชำระ กรุณาตรวจยอดที่รับ" },
  { codes: ["down_payment_pending"], message: "มีเงินดาวน์รอยืนยันอยู่ ให้ยืนยันหรือถอนรายการนั้นก่อน" },
  { codes: ["instalment_unavailable"], message: "งวดนี้รับเงินไม่ได้แล้ว กรุณาเปิดหน้านี้ใหม่" },
  { codes: ["invoice_due_date_required"], message: "เลือกวันครบกำหนดชำระก่อนออกใบแจ้งชำระ" },
  { codes: ["reservation_contract_required"], message: "ต้องมีสัญญาจองฉบับปัจจุบันก่อนออกใบแจ้งชำระเงินจอง" },
  { codes: ["transfer_amount_required", "transfer_payment_unavailable"], fix: "tab:money", message: "ต้องคิดยอดวันโอนก่อน จึงรับเงินหรือออกใบแจ้งชำระวันโอนได้" },
  { codes: ["clears_first_required"], message: "ยอดรับไม่ครบยอดวันโอน ให้เลือกว่าจะตัดค่าบ้านหรือค่าใช้จ่ายวันโอนก่อน ถ้าส่งรายการไว้แล้ว ให้ถอนรายการแล้วบันทึกใหม่" },
  { codes: ["invoice_has_payment"], message: "ใบแจ้งชำระนี้มีเงินรับแล้วหรือรอยืนยันอยู่ จึงยกเลิกไม่ได้" },
  { codes: ["invoice_cancel_reason_required"], message: "กรอกเหตุผลที่ยกเลิกใบแจ้งชำระ" },
  { codes: ["billing_note_unavailable"], message: "ใบวางบิลงานเพิ่มออกได้หลังลงนามสัญญา และยกเลิกได้เฉพาะใบที่ยังใช้อยู่ กรุณาเปิดหน้าใหม่เพื่อดูสถานะล่าสุด" },
  { codes: ["billing_note_accounts_required"], fix: "issuer", message: `ยังไม่ได้ใส่บัญชีรับเงินของบริษัท ลูกค้าจะไม่รู้ว่าต้องโอนเข้าบัญชีไหน ${askExecutive}` },
  { codes: ["invalid_billing_note"], message: "ข้อมูลบนใบวางบิลไม่ถูกต้อง กรุณาตรวจเลขที่ งวด รายการ และจำนวนเงิน" },
  { codes: ["billing_note_year_changed"], message: "เลขที่ใบวางบิลไม่ตรงกับปีปัจจุบัน หน้านี้อาจเปิดค้างข้ามปี กรุณาเปิดหน้าใหม่เพื่อใช้เลขของปีนี้" },
  { codes: ["billing_note_number_taken"], message: billingNoteTaken },
  { codes: ["billing_note_cancel_reason_required"], message: "กรอกเหตุผลที่ยกเลิกใบวางบิล" },
  { codes: ["nothing_to_bill"], message: "งวดนี้ชำระครบแล้ว ไม่ต้องออกใบแจ้งชำระ" },
  { codes: ["no_unpaid_down_payment", "down_plan_unavailable"], message: "แผนดาวน์เปลี่ยนไปแล้ว กรุณาเปิดหน้านี้ใหม่" },
  { codes: ["invalid_down_payment"], message: "ยอดงวดดาวน์ต้องมากกว่า 0 และน้อยกว่ายอดคงเหลือ" },
  { codes: ["balance_already_billed", "down_payment_unavailable", "transfer_amount_unavailable"], message: "ออกใบแจ้งชำระยอดคงเหลือหรือบันทึกวันโอนไปแล้ว จึงเปลี่ยนยอดไม่ได้ ใช้การแก้ไขสัญญาแทน" },
  { codes: ["invalid_transfer_amount"], message: "ยอดวันโอนไม่ถูกต้อง ส่วนต่างที่หักต้องไม่เกินยอดคงเหลือ" },
  { codes: ["payment_method_required"], message: "กรุณาเลือกวิธีชำระ เงินสดหรือกู้ธนาคาร" },
  { codes: ["booking_amount_required"], message: "สรุปการจองยังไม่มียอดจอง กรุณาบันทึกสรุปการจองใหม่พร้อมยอดจอง" },
  { codes: ["customer_documents_required"], message: "ต้องได้รับสำเนาบัตรประชาชนและทะเบียนบ้านก่อนทำสัญญาจอง" },
  { codes: ["booking_payment_requires_unsigned_reservation"], message: "รับเงินจองได้เฉพาะก่อนลงนามสัญญาจะซื้อจะขาย" },
  { codes: ["invalid_unit_change", "invalid_signed_plot_change"], message: "ข้อมูลการเปลี่ยนบ้าน/แปลงไม่ถูกต้อง กรุณาตรวจแปลงใหม่ ราคา และเหตุผลแล้วบันทึกใหม่" },
  { codes: ["work_not_accepted"], message: "ยังตรวจรับงานไม่ครบทุกงวด ตรวจรับให้ครบก่อน จึงบันทึกวันส่งมอบบ้านได้" },
  { codes: ["handover_unavailable"], message: "บันทึกวันส่งมอบได้เฉพาะโครงการที่ทำสัญญาแล้วและยังไม่ปิดโครงการ กรุณาเปิดหน้าใหม่" },
  { codes: ["invalid_handover_date"], message: "กรอกวันที่อย่างน้อยหนึ่งวัน และต้องไม่เป็นวันในอนาคต" },
  { codes: ["case_not_completable"], message: "ปิดโครงการไม่ได้ ต้องรับชำระครบทุกงวดและบันทึกวันส่งมอบบ้านแล้ว กรุณาเปิดหน้าใหม่เพื่อดูสถานะล่าสุด" },
  { codes: ["invalid_house_brief"], message: "ตรวจข้อมูลความต้องการบ้านก่อนบันทึก" },
  { codes: ["house_brief_model_invalid"], message: "แบบบ้านที่เลือกใช้ไม่ได้ ต้องเป็นแบบบ้านของบ้านคุณภาพที่เปิดใช้งานอยู่ กรุณาเลือกใหม่" },
  // Website enquiries (#131). The anon-only codes (invalid_model, invalid_message, notice_version_not_accepted, web_enquiry_rate_limited)
  // are shown by the site form itself; they are mapped here so the coverage check stays complete.
  { codes: ["already_claimed"], message: "มีเพื่อนร่วมงานรับเรื่องนี้ไปแล้ว รายการถูกอัปเดตให้ใหม่" },
  { codes: ["enquiry_closed"], message: "เรื่องนี้ถูกปิดไปแล้ว รายการถูกอัปเดตให้ใหม่" },
  { codes: ["stale_enquiry"], message: "เรื่องนี้เพิ่งมีการเปลี่ยนแปลง รายการถูกอัปเดตให้ใหม่ ลองทำรายการอีกครั้ง" },
  { codes: ["enquiry_not_found"], message: "ไม่พบเรื่องนี้แล้ว อาจถูกลบไปแล้ว รายการถูกอัปเดตให้ใหม่" },
  { codes: ["invalid_handler"], message: "เลือกผู้รับเรื่องไม่ได้ ต้องเป็นพนักงานหรือผู้บริหารที่ยังใช้งานอยู่" },
  { codes: ["invalid_lead"], message: "ไม่พบ Lead ที่เลือก กรุณาเปิดรายการใหม่" },
  { codes: ["invalid_model", "invalid_message", "notice_version_not_accepted"], message: "ข้อมูลที่ส่งมาจากเว็บไซต์ไม่ถูกต้อง" },
  { codes: ["web_enquiry_rate_limited"], message: "ส่งถี่เกินไป กรุณารอสักครู่แล้วลองใหม่" },
];

const table = new Map(groups.flatMap(group => group.codes.map(code => [code, group] as const)));
export const errorCodes = [...table.keys()];

const fallbacks: Record<ErrorScope, { stale: string[]; denied: string; data: string[]; dataMessage: string; other: string }> = {
  sales: { stale: ["PT409", "40P01"], denied: "คุณไม่มีสิทธิ์ทำรายการนี้ หรือสิทธิ์เพิ่งเปลี่ยน กรุณาเปิดหน้าใหม่",
    data: ["22023", "22003", "23514", "23502"], dataMessage: badData, other: "บันทึกไม่ได้ กรุณาลองใหม่ หากยังไม่ได้ให้ติดต่อผู้บริหาร" },
  walkin: { stale: ["PT409", "40001"], denied: "คุณไม่มีสิทธิ์แก้ไขรายการนี้ หรือสิทธิ์เพิ่งเปลี่ยน กรุณาเปิดรายการใหม่",
    data: ["22023"], dataMessage: "ข้อมูลหรือผู้ดูแลไม่ถูกต้อง กรุณาตรวจสอบแล้วลองใหม่",
    other: "บันทึกไม่สำเร็จ กรุณาลองส่งซ้ำจากฟอร์มเดิม หากยังไม่ได้ให้ติดต่อผู้ดูแล" },
};

/** Thai message (and the fix kind, when someone can act on it) for a raised code; unknown codes fall back by SQLSTATE and never echo backend text. */
export function describeError(scope: ErrorScope, sqlstate?: string, code?: string): { message: string; fix?: FixKind } {
  const entry = code === undefined ? undefined : table.get(code);
  if (entry) return { message: scope === "walkin" && entry.walkin ? entry.walkin : entry.message, fix: entry.fix };
  const fallback = fallbacks[scope];
  if (sqlstate && fallback.stale.includes(sqlstate)) return { message: scope === "walkin" ? staleLead : staleCase };
  if (sqlstate === "42501") return { message: fallback.denied };
  if (scope === "sales" && sqlstate === "23505") return { message: "มีรายการนี้แล้ว หรือบ้าน/แปลงถูกจองไปแล้ว กรุณาตรวจสอบรายการล่าสุด" };
  if (sqlstate && fallback.data.includes(sqlstate)) return { message: fallback.dataMessage };
  return { message: fallback.other };
}

const executiveOnly = new Set<FixKind>(["issuer", "permissions"]);
const taskLabels: Record<FixTask, string> = { close: "บันทึกข้อตกลงปิดงาน", amend: "บันทึกข้อตกลงแก้ไขสัญญา", design: "กำหนดค่าออกแบบ", reserve: "ทำสัญญาจอง" };
const tabLabels: Record<FixTab, string> = { design: "ออกแบบ", quotation: "ใบเสนอราคา", contract: "สัญญา", money: "การเงิน" };

/** Turns a fix kind into a link; undefined when the place is closed to this actor or the id it needs is unknown. */
export function resolveFix(kind: FixKind | undefined, context: FixContext): Fix | undefined {
  if (!kind || (executiveOnly.has(kind) && !context.isExecutive)) return undefined;
  if (kind === "issuer") return { label: "ไปตั้งค่าบริษัทผู้ออกเอกสาร", href: `/sales/settings/issuers${context.brand ? `?brand=${context.brand}` : ""}` };
  if (kind === "permissions") return { label: "ไปตั้งค่าสิทธิ์", href: `/sales/settings/permissions${context.staffId ? `?staff=${context.staffId}` : ""}` };
  if (kind === "lead-project") return context.leadId ? { label: "ไปที่หน้าผู้สนใจ", href: `/leads/${context.leadId}` } : undefined;
  if (!context.caseId) return undefined;
  const [type, name] = kind.split(":");
  return type === "task"
    ? { label: `ไปที่ ${taskLabels[name as FixTask]}`, href: `/sales/${context.caseId}?task=${name}` }
    : { label: `ไปที่แท็บ${tabLabels[name as FixTab]}`, href: `/sales/${context.caseId}?tab=${name}` };
}

/** Message and fix link for a prerequisite shown before the user submits, from the same table as the rejection. */
export function guidance(code: string, context: FixContext): { message: string; fix?: Fix } {
  const { message, fix } = describeError("sales", undefined, code);
  return { message, fix: resolveFix(fix, context) };
}

/** What an action returns for a rejected call: the message plus the resolved fix link. */
export function errorState(scope: ErrorScope, error: { code?: string; message?: string }, context: FixContext): { error: string; fix?: Fix } {
  const { message, fix } = describeError(scope, error.code, error.message);
  return { error: message, fix: resolveFix(fix, context) };
}
