"use client";

import { Fragment, useState, type ReactNode } from "react";
import { BUDGET_OPTIONS, filterModels, NO_FILTER } from "@/lib/site/catalog-filter";
import type { HouseModelCard } from "@/lib/site/house-model-schema";

// The landing page's price pills. `cards` are rendered on the server; this leaf only decides which of them to show.
export function BudgetCatalog({ models, cards }: { models: HouseModelCard[]; cards: Record<string, ReactNode> }) {
  const [budget, setBudget] = useState("");
  const shown = filterModels(models, { ...NO_FILTER, budget });
  return (
    <div className="catalog">
      <form aria-label="ตัวกรองราคา">
        <fieldset className="filters">
          <legend className="sr-only">งบประมาณสร้างบ้าน</legend>
          {[{ value: "", label: "ทั้งหมด" }, ...BUDGET_OPTIONS].map(option => (
            <label key={option.value}>
              <input type="radio" name="budget" value={option.value} checked={budget === option.value} onChange={() => setBudget(option.value)} />
              <span>{option.label}</span>
            </label>
          ))}
        </fieldset>
      </form>
      <p className="result-count" role="status">พบ <strong>{shown.length}</strong> แบบบ้าน</p>
      {shown.length === 0 && <p className="empty-results">ไม่พบแบบบ้านตามตัวกรองที่เลือก ลองเปลี่ยนหรือล้างตัวกรอง</p>}
      <div className="home-grid">{shown.map(model => <Fragment key={model.slug}>{cards[model.slug]}</Fragment>)}</div>
    </div>
  );
}
