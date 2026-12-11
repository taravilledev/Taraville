import Image from "next/image";
import Link from "next/link";
import type { HouseModelCard } from "@/lib/site/house-model-schema";
import { formatStartingPrice } from "@/lib/site/format-price";
import { mediaUrl } from "@/lib/site/media";
import { sitePath } from "@/lib/site/site-path";

// A row is left out when its field is absent from the RPC card.
function specRows(model: HouseModelCard) {
  const rows: { label: string; value: string; className?: string }[] = [];
  if (model.usable_area_m2 !== undefined) rows.push({ label: "พื้นที่ใช้สอย", value: `${model.usable_area_m2} ตร.ม.` });
  if (model.bedrooms !== undefined) rows.push({ label: "ห้องนอน", value: `${model.bedrooms} ห้อง` });
  if (model.bathrooms !== undefined) rows.push({ label: "ห้องน้ำ", value: `${model.bathrooms} ห้อง` });
  if (model.parking !== undefined) rows.push({ label: "ที่จอดรถ", value: `${model.parking} คัน` });
  if (model.starting_price !== undefined) {
    rows.push({ label: "ราคาเริ่มต้น", value: formatStartingPrice(model.starting_price), className: "home-price" });
  }
  return rows;
}

export function HouseModelCardView({ model }: { model: HouseModelCard }) {
  const rows = specRows(model);
  return (
    <article className="home-card">
      <Link className="home-card-link" href={sitePath(`/models/${model.slug}`)} aria-labelledby={`model-${model.slug} model-title-${model.slug}`}>
        <div className="home-photo">
          {model.hero && (
            <Image src={mediaUrl(model.hero.path)} alt={model.hero.alt || model.name} fill sizes="(max-width: 740px) 100vw, (max-width: 1050px) 50vw, 33vw" />
          )}
        </div>
        <div className="home-content">
          <p className="home-type" id={`model-${model.slug}`}>{model.series ? `${model.code} · ${model.series}` : model.code}</p>
          <h3 id={`model-title-${model.slug}`}>{model.name}</h3>
          {model.tagline && <p>{model.tagline}</p>}
          {rows.length > 0 && (
            <dl className="home-specs">
              {rows.map(row => <div key={row.label} className={row.className}><dt>{row.label}</dt><dd>{row.value}</dd></div>)}
            </dl>
          )}
        </div>
      </Link>
    </article>
  );
}
