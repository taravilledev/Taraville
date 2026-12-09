import Image from "next/image";
import type { HouseModelImage } from "@/lib/site/house-model-schema";
import { mediaUrl } from "@/lib/site/media";

// Enlarging uses the native HTML `popover` attribute: no client JS. Intrinsic size is nominal; the CSS fixes the box.
const PLAN_WIDTH = 1600;
const PLAN_HEIGHT = 1200;

export function ModelPlans({ name, plans }: { name: string; plans: HouseModelImage[] }) {
  if (plans.length === 0) return null;
  const items = [...plans]
    .sort((a, b) => (a.floor ?? 0) - (b.floor ?? 0))
    .map((plan, index) => {
      const title = plan.floor === undefined ? "แปลน" : `แปลนชั้น ${plan.floor}`;
      return { plan, index, title, alt: plan.alt || `${name} ${title}` };
    });
  return (
    <section className="model-plans" aria-labelledby="plans-heading">
      <h2 id="plans-heading">แปลนบ้านแต่ละชั้น</h2>
      <div className="floor-plans" data-plan-count={items.length}>
        {items.map(({ plan, index, title, alt }) => (
          <figure key={plan.path}>
            <button className="plan-trigger" type="button" popoverTarget={`plan-${index}`} aria-label={`ขยาย${title}`}>
              <Image src={mediaUrl(plan.path)} alt={alt} width={PLAN_WIDTH} height={PLAN_HEIGHT} sizes="(max-width: 1000px) 100vw, 50vw" />
              <span>ขยายภาพ <span aria-hidden="true">↗</span></span>
            </button>
            <figcaption><strong>{title}</strong>{plan.caption && <><br />{plan.caption}</>}</figcaption>
          </figure>
        ))}
      </div>
      {items.map(({ plan, index, title, alt }) => (
        <div key={plan.path} id={`plan-${index}`} className="plan-viewer" popover="auto" role="dialog" aria-labelledby={`plan-${index}-title`}>
          <div className="plan-viewer-header">
            <h2 id={`plan-${index}-title`}>{`${name} ${title}`}</h2>
            <button className="button small" type="button" popoverTarget={`plan-${index}`} popoverTargetAction="hide" autoFocus>ปิด</button>
          </div>
          <Image src={mediaUrl(plan.path)} alt={alt} width={PLAN_WIDTH} height={PLAN_HEIGHT} sizes="(max-width: 1000px) 100vw, 1000px" />
        </div>
      ))}
    </section>
  );
}
