import type { HouseModelDetail } from "@/lib/site/house-model-schema";
import { formatStartingPrice } from "@/lib/site/format-price";

// A row is left out when its field is absent from the RPC result.
function specRows(model: HouseModelDetail) {
  const rows: { label: string; value: string; className?: string }[] = [];
  if (model.series) rows.push({ label: "ซีรีส์แบบบ้าน", value: model.series });
  if (model.storeys !== undefined) rows.push({ label: "จำนวนชั้น", value: `${model.storeys} ชั้น` });
  if (model.min_land_wah2 !== undefined) rows.push({ label: "ขนาดที่ดินขั้นต่ำ", value: `${model.min_land_wah2} ตร.ว.` });
  if (model.frontage_m !== undefined) rows.push({ label: "หน้ากว้างที่ดิน", value: `${model.frontage_m} ม.` });
  if (model.depth_m !== undefined) rows.push({ label: "ความลึกที่ดิน", value: `${model.depth_m} ม.` });
  if (model.usable_area_m2 !== undefined) rows.push({ label: "พื้นที่ใช้สอย", value: `${model.usable_area_m2} ตร.ม.` });
  if (model.bedrooms !== undefined) rows.push({ label: "ห้องนอน", value: `${model.bedrooms} ห้อง` });
  if (model.bathrooms !== undefined) rows.push({ label: "ห้องน้ำ", value: `${model.bathrooms} ห้อง` });
  if (model.parking !== undefined) rows.push({ label: "ที่จอดรถ", value: `${model.parking} คัน` });
  if (model.starting_price !== undefined) rows.push({ label: "ราคาเริ่มต้น", value: formatStartingPrice(model.starting_price), className: "home-price" });
  return rows;
}

export function ModelSpecs({ model }: { model: HouseModelDetail }) {
  const rows = specRows(model);
  if (rows.length === 0) return null;
  return (
    <dl className="home-specs model-specs">
      {rows.map(row => <div key={row.label} className={row.className}><dt>{row.label}</dt><dd>{row.value}</dd></div>)}
    </dl>
  );
}
