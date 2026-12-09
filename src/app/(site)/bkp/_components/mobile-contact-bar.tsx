import { BKP_CONTACT } from "@/lib/walkin/bkp-contact";

// Shown on narrow screens only (site.css).
export function MobileContactBar() {
  return (
    <div className="mobile-contact">
      <a href={BKP_CONTACT.phoneHref}>โทร {BKP_CONTACT.phoneDisplay}</a>
      <a href={BKP_CONTACT.lineUrl}>LINE</a>
    </div>
  );
}
