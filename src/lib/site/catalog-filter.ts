import type { HouseModelCard } from "./house-model-schema";

export type CatalogFilter = { budget: string; series: string; land: string };
export const NO_FILTER: CatalogFilter = { budget: "", series: "", land: "" };
export const BUDGET_OPTIONS = [
  { value: "under-5", label: "ไม่เกิน 5 ล้าน" },
  { value: "5-to-7", label: "มากกว่า 5 ถึง 7 ล้าน" },
  { value: "7-to-10", label: "มากกว่า 7 ถึง 10 ล้าน" },
  { value: "over-10", label: "เกิน 10 ล้าน" },
];
export const LAND_OPTIONS = [50, 80, 100, 150, 200];

type Filterable = Pick<HouseModelCard, "starting_price" | "series" | "min_land_wah2">;

// Bands in baht; the upper edge belongs to the lower band (5,000,000 is "under-5").
function priceBand(baht: number): string {
  if (baht <= 5_000_000) return "under-5";
  if (baht <= 7_000_000) return "5-to-7";
  if (baht <= 10_000_000) return "7-to-10";
  return "over-10";
}

// A model missing the field a filter asks about does not match that filter.
export function filterModels<T extends Filterable>(models: T[], filter: CatalogFilter): T[] {
  return models.filter(
    model =>
      (!filter.budget || (model.starting_price !== undefined && priceBand(model.starting_price) === filter.budget)) &&
      (!filter.series || model.series === filter.series) &&
      (!filter.land || (model.min_land_wah2 !== undefined && model.min_land_wah2 <= Number(filter.land))),
  );
}
