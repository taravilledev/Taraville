import { z } from "zod";

// ADR 0080: the stored role `sale` is shown as Staff (พนักงาน). Only the screens say "พนักงาน"; the database and code keep `sale`.
export const roleLabels = { executive: "ผู้บริหาร", sale: "พนักงาน" } as const;
export type StaffRole = keyof typeof roleLabels;

// A job title is a display label only: it grants and removes nothing.
export const jobTitleLabels = { sales: "ฝ่ายขาย", stock: "สต็อก", marketing: "การตลาด", accounting: "บัญชี", other: "อื่นๆ" } as const;
export type JobTitle = keyof typeof jobTitleLabels;
export const jobTitleSchema = z.enum(Object.keys(jobTitleLabels) as [JobTitle, ...JobTitle[]]);

/** "พนักงาน · ฝ่ายขาย", or just the role while no title is set. */
export function roleWithTitle(role: StaffRole, jobTitle?: JobTitle | null): string {
  return jobTitle ? `${roleLabels[role]} · ${jobTitleLabels[jobTitle]}` : roleLabels[role];
}
