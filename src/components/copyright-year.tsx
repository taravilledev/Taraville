import { cacheLife } from "next/cache";
import { todayInBangkok } from "@/lib/sales/date";

/** The footer is part of the prerendered page, where the clock may only be read through a cache (renewed every day). */
export async function CopyrightYear() {
  "use cache";
  cacheLife("days");
  return todayInBangkok().slice(0, 4);
}
