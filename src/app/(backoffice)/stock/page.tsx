import { redirect } from "next/navigation";

// The card page is gone (ADR 0095): every stock page has its own menu item. Old links land on ของในคลัง.
export default function StockPage() {
  redirect("/stock/on-hand");
}
