"use server";

import { randomUUID } from "node:crypto";
import { z } from "zod";
import { requireStockStaff } from "@/lib/supabase/staff";
import { salesFailure, salesMutation } from "@/lib/sales/mutations";
import { COST_KINDS } from "@/lib/stock/cost-view";
import type { ActionState } from "@/app/(backoffice)/walkin/action-form";

const invalid = { error: "กรุณาตรวจสอบข้อมูลในแบบฟอร์ม" };
const requestId = z.uuid();
const version = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const site = z.string().trim().min(1).max(200);
const location = z.string().max(500);

export async function registerProject(context: unknown, _state: ActionState, form: FormData): Promise<ActionState> {
  const session = await requireStockStaff(true);
  const id = requestId.safeParse(context);
  const fields = z.object({ site, location, firstPlot: z.string().trim().max(100) })
    .safeParse({ site: form.get("site_name"), location: form.get("location") ?? "", firstPlot: form.get("first_plot") ?? "" });
  if (!id.success || !fields.success) return invalid;
  const input = { p_site_name: fields.data.site, p_location: fields.data.location, p_request_id: id.data };
  if (!fields.data.firstPlot) return salesMutation(session, "stock_register_project", input, "/stock/projects");
  // salesMutation redirects on success, so the register call is made here and the plot is saved through the existing action path after it.
  // A retry replays the same register request id, so a failed plot never registers the Project twice.
  const { data, error } = await session.supabase.rpc("stock_register_project", input);
  if (error) return salesFailure(error, input, session.staff);
  const project = z.object({ id: z.uuid() }).safeParse(data);
  if (!project.success) return { error: "บันทึกแล้วแต่โหลดรายการไม่ได้ กรุณาเปิดหน้ารายการโครงการใหม่" };
  return salesMutation(session, "stock_save_plot", {
    p_project_id: project.data.id, p_plot_id: null, p_name: fields.data.firstPlot, p_is_active: true, p_request_id: randomUUID(),
  }, `/stock/projects/${project.data.id}`);
}

export async function updateProject(context: unknown, _state: ActionState, form: FormData): Promise<ActionState> {
  const session = await requireStockStaff(true);
  const ids = z.object({ projectId: z.uuid(), version, requestId }).safeParse(context);
  // A Lead-origin Project may clear its site name, so only the length is checked here; the RPC decides the rest.
  const fields = z.object({ site: z.string().max(200), location }).safeParse({ site: form.get("site_name") ?? "", location: form.get("location") ?? "" });
  if (!ids.success || !fields.success) return invalid;
  return salesMutation(session, "stock_update_project", {
    p_project_id: ids.data.projectId, p_version: ids.data.version, p_site_name: fields.data.site,
    p_location: fields.data.location, p_request_id: ids.data.requestId,
  }, `/stock/projects/${ids.data.projectId}`);
}

export async function setProjectCostInfo(context: unknown, _state: ActionState, form: FormData): Promise<ActionState> {
  const session = await requireStockStaff(true);
  const ids = z.object({ projectId: z.uuid(), version, requestId }).safeParse(context);
  const kind = z.enum(COST_KINDS).safeParse(form.get("cost_kind"));
  if (!ids.success) return invalid;
  if (!kind.success) return { error: "กรุณาเลือกบริษัทและประเภท" };
  return salesMutation(session, "stock_set_project_cost_info", {
    p_project_id: ids.data.projectId, p_version: ids.data.version, p_cost_kind: kind.data,
    // This release books Baan Kunapap's own sites and customers' houses, which belong to no company book (ADR 0094 decision 10).
    p_cost_company: kind.data === "development" ? "BAAN_KUNAPAP" : null, p_request_id: ids.data.requestId,
  }, `/stock/projects/${ids.data.projectId}`);
}

export async function savePlot(context: unknown, _state: ActionState, form: FormData): Promise<ActionState> {
  const session = await requireStockStaff(true);
  const ids = z.object({ projectId: z.uuid(), plotId: z.uuid().nullable(), requestId }).safeParse(context);
  const fields = z.object({ name: z.string().trim().min(1).max(100) }).safeParse({ name: form.get("name") });
  if (!ids.success || !fields.success) return invalid;
  return salesMutation(session, "stock_save_plot", {
    p_project_id: ids.data.projectId, p_plot_id: ids.data.plotId, p_name: fields.data.name,
    // The form only adds or renames; deactivating is its own action below.
    p_is_active: true, p_request_id: ids.data.requestId,
  }, `/stock/projects/${ids.data.projectId}`);
}

export async function deactivatePlot(context: unknown, _state: ActionState, form: FormData): Promise<ActionState> {
  const session = await requireStockStaff(true);
  const ids = z.object({ projectId: z.uuid(), plotId: z.uuid(), name: z.string(), requestId }).safeParse(context);
  if (!ids.success || form.get("confirm_operation") !== "on") return { error: "กรุณายืนยันก่อนปิดใช้งานแปลง" };
  return salesMutation(session, "stock_save_plot", {
    p_project_id: ids.data.projectId, p_plot_id: ids.data.plotId, p_name: ids.data.name,
    p_is_active: false, p_request_id: ids.data.requestId,
  }, `/stock/projects/${ids.data.projectId}`);
}

export async function cancelStockProject(context: unknown, _state: ActionState, form: FormData): Promise<ActionState> {
  const session = await requireStockStaff(true);
  if (session.staff.role !== "executive") return { error: "เฉพาะผู้บริหารเท่านั้นที่ยกเลิกโครงการได้" };
  const ids = z.object({ projectId: z.uuid(), version, requestId }).safeParse(context);
  const reason = z.string().trim().min(1).max(500).safeParse(form.get("reason"));
  if (!ids.success || !reason.success || form.get("confirm_operation") !== "on") {
    return { error: "กรุณาระบุเหตุผลการยกเลิก (ไม่เกิน 500 ตัวอักษร) และยืนยัน" };
  }
  return salesMutation(session, "walkin_cancel_project", {
    p_project_id: ids.data.projectId, p_expected_version: ids.data.version, p_request_id: ids.data.requestId, p_reason: reason.data,
  }, `/stock/projects/${ids.data.projectId}`);
}
