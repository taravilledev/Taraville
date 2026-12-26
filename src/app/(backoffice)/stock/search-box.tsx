import { Search } from "lucide-react";
import { Input } from "@/components/ui/input";

/** The search field of a filter form; the form around it applies what is typed. */
export function SearchBox({ defaultValue, placeholder }: { defaultValue: string; placeholder: string }) {
  return <div className="relative w-full min-w-0 sm:w-80">
    <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
    <Input type="search" name="q" aria-label={placeholder} placeholder={placeholder} defaultValue={defaultValue} maxLength={200} autoComplete="off" className="w-full pl-10" />
  </div>;
}
