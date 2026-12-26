import type { requireStaff } from "@/lib/supabase/staff";
import { PROJECT_COLUMNS, projectSchema, type Project } from "@/lib/walkin/models";
import type { SalesCase } from "@/lib/sales/models";
import { Drawer } from "@/components/drawer";
import { CancelProject } from "./project-controls";

/** The quality-house Project an Executive may cancel from its own page: undefined when there is nothing to cancel, null when it could not be read. */
export async function cancellableProject(supabase: Awaited<ReturnType<typeof requireStaff>>["supabase"], sale: SalesCase): Promise<Project | null | undefined> {
  // A completed sale must be closed out first (the "close" task); the form returns once the sale is cancelled.
  if (!sale.project_id || sale.status === "completed") return undefined;
  const { data, error } = await supabase.from("projects").select(PROJECT_COLUMNS).eq("id", sale.project_id).maybeSingle();
  const project = projectSchema.nullable().safeParse(data);
  if (error || !project.success) return null;
  return project.data?.status === "active" ? project.data : undefined;
}

/** Opened from จัดการโครงการ through its hidden button. */
export function CancelProjectDialog({ sale, project, openerId }: { sale: SalesCase; project: Project; openerId: string }) {
  return <Drawer name="cancel-project" title={`ยกเลิกโครงการ ${project.code}`} isCentred trigger={<button type="button" id={openerId} hidden />}>
    <CancelProject leadId={sale.lead_id} project={project} openCaseId={sale.status === "cancelled" ? undefined : sale.id} />
  </Drawer>;
}
