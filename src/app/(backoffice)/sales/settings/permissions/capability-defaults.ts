import { z } from "zod";
import type { StaffRole } from "@/lib/staff-labels";

// Shape of rpc sales_capability_defaults(): the actions Staff (stored role `sale`, ADR 0080) may do with no per-person override.
// Executives get everything, so only `sale` is listed. The rpc also returns `staff: []` for one release (the previous code's schema needs it):
// accepted and ignored here.
export const capabilityDefaultsSchema = z.object({ sale: z.string().array(), staff: z.string().array().optional() });
export type CapabilityDefaults = z.infer<typeof capabilityDefaultsSchema>;

export function parseCapabilityDefaults(data: unknown): CapabilityDefaults | null {
  const parsed = capabilityDefaultsSchema.safeParse(data);
  return parsed.success ? parsed.data : null;
}

export function defaultEnabled(role: StaffRole, action: string, defaults: CapabilityDefaults): boolean {
  return role === "executive" || defaults.sale.includes(action);
}

// No own/all choice: catalog.manage, website.manage and every Stock action are always scope "all" (the DB enforces it for stock.* and website.manage).
export const isScopeFixed = (action: string) => action === "catalog.manage" || action === "website.manage" || action.startsWith("stock.");

// A default always applies with scope "all"; "own" exists only as a per-person narrowing.
export const defaultScope = (): "all" => "all";
