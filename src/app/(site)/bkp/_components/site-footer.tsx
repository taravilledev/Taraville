import { BKP_CONTACT } from "@/lib/walkin/bkp-contact";
import { COMPANIES } from "@/lib/walkin/companies";

const brand = COMPANIES.BAAN_KUNAPAP;

export function SiteFooter() {
  return (
    <footer className="site-footer wrap">
      <div>
        <strong>{brand.brandName}</strong>
        <p>{brand.name}</p>
        <p>{BKP_CONTACT.address}</p>
      </div>
      <div>
        <a href={BKP_CONTACT.phoneHref}>โทร {BKP_CONTACT.phoneDisplay}</a>
        <a href={BKP_CONTACT.lineUrl}>LINE {BKP_CONTACT.lineId}</a>
      </div>
    </footer>
  );
}
