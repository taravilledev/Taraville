import { redirect } from "next/navigation";

// The first tab; it sends on a person who may not open it (ADR 0095).
export default function SettingsPage() {
  redirect("/sales/settings/catalog");
}
