import { ChipLink, chipRowClass } from "@/components/chip-links";
import { listHref, type LeadFilters } from "@/lib/walkin/lead-list";

type Counts = { all: number; taraville: number; baanKunapap: number };

// Counts follow every filter except brand; each chip is also the brand filter. The survey filters are per brand, so they reset with it.
export function BrandTiles({ filters, counts }: { filters: LeadFilters; counts: Counts }) {
  const chips = [
    { brand: undefined, label: "ทั้งสองแบรนด์", count: counts.all },
    { brand: "BAAN_KUNAPAP", label: "บ้านคุณภาพ", count: counts.baanKunapap },
    { brand: "TARAVILLE", label: "ธาราวิลล์", count: counts.taraville },
  ] as const;
  return <nav className={chipRowClass} aria-label="กรองตามแบรนด์">
    {chips.map(chip => <ChipLink key={chip.label} count={chip.count} isCurrent={filters.brand === chip.brand}
      href={listHref(filters, { brand: chip.brand, budget: undefined, channel: undefined, page: undefined })}>{chip.label}</ChipLink>)}
  </nav>;
}
