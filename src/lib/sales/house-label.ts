import { modelLabel } from "./house-brief";
import type { SalesCase } from "./models";
import type { Reservation } from "./reservation-models";

type Sale = Pick<SalesCase, "brand" | "house_model_id" | "house_model_options" | "house_brief">;
const bookedHouse = (house: unknown) => {
  const { storeys, bedrooms } = (house ?? {}) as { storeys?: number | null; bedrooms?: number | null };
  return [storeys ? `บ้าน ${storeys} ชั้น` : null, bedrooms ? `${bedrooms} ห้องนอน` : null].filter(Boolean).join(" ") || null;
};

/** The house of a project in a few words: the catalog model of a quality house, or what the latest booking summary says. Null when nobody chose one. */
export function houseLabel(sale: Sale, reservation: Pick<Reservation, "last_summary"> | null): string | null {
  if (sale.brand === "TARAVILLE") return bookedHouse(reservation?.last_summary?.house);
  const model = sale.house_model_options?.find(option => option.id === sale.house_model_id);
  return model ? modelLabel(model) : sale.house_brief?.model || null;
}
