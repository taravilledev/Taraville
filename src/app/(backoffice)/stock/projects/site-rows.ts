import type { StockProject } from "@/lib/stock/projects";

/** Money already handed over: what the payee gets, less the part still waiting. */
export const paidCents = (total: string, unpaid: string) => (BigInt(total) - BigInt(unpaid)).toString();

/** A customer's house belongs to no company book, so only a development needs a company. */
export const lacksCostInfo = (site: Pick<StockProject, "status" | "cost_kind" | "cost_company">) =>
  site.status === "active" && (!site.cost_kind || (site.cost_kind === "development" && !site.cost_company));
