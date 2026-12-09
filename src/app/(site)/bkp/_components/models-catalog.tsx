"use client";

import { Fragment, useState, type ChangeEvent, type ReactNode } from "react";
import { BUDGET_OPTIONS, filterModels, LAND_OPTIONS, NO_FILTER, type CatalogFilter } from "@/lib/site/catalog-filter";
import type { HouseModelCard } from "@/lib/site/house-model-schema";

// `cards` are rendered on the server (next/image, links); this leaf only decides which of them to show.
export function ModelsCatalog({ models, cards }: { models: HouseModelCard[]; cards: Record<string, ReactNode> }) {
  const [filter, setFilter] = useState<CatalogFilter>(NO_FILTER);
  const series = [...new Set(models.map(model => model.series).filter((value): value is string => Boolean(value)))].sort();
  const shown = filterModels(models, filter);
  const set = (key: keyof CatalogFilter) => (event: ChangeEvent<HTMLSelectElement>) => setFilter({ ...filter, [key]: event.target.value });

  return (
    <div className="catalog">
      <form className="catalog-controls" aria-label="ตัวกรองแบบบ้าน" onReset={() => setFilter(NO_FILTER)}>
        <label>
          <span className="sr-only">ซีรีส์แบบบ้าน</span>
          <span className="select-control">
            <select name="series" value={filter.series} onChange={set("series")}>
              <option value="">ซีรีส์แบบบ้าน</option>
              {series.map(value => <option key={value} value={value}>{value}</option>)}
            </select>
          </span>
        </label>
        <label>
          <span className="sr-only">ขนาดที่ดิน</span>
          <span className="select-control">
            <select name="land" value={filter.land} onChange={set("land")}>
              <option value="">ขนาดที่ดิน (ตร.ว.)</option>
              {LAND_OPTIONS.map(value => <option key={value} value={value}>ไม่เกิน {value} ตร.ว.</option>)}
            </select>
          </span>
        </label>
        <label>
          <span className="sr-only">งบประมาณสร้างบ้าน</span>
          <span className="select-control">
            <select name="budget" value={filter.budget} onChange={set("budget")}>
              <option value="">งบประมาณสร้างบ้าน</option>
              {BUDGET_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </span>
        </label>
        <button className="filter-reset" type="reset">ล้างตัวกรอง</button>
      </form>
      <p className="result-count" role="status">พบ <strong>{shown.length}</strong> แบบบ้าน</p>
      {shown.length === 0 && <p className="empty-results">ไม่พบแบบบ้านตามตัวกรองที่เลือก ลองเปลี่ยนหรือล้างตัวกรอง</p>}
      <div className="home-grid">{shown.map(model => <Fragment key={model.slug}>{cards[model.slug]}</Fragment>)}</div>
    </div>
  );
}
