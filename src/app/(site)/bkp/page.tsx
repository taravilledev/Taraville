import { COMPANIES } from "@/lib/walkin/companies";
import { BKP_CONTACT } from "@/lib/walkin/bkp-contact";
import { getHouseModels } from "@/lib/site/house-models";

// Phase 1 placeholder: phase 2 replaces it with the landing page.
export default async function BkpHome() {
  const models = await getHouseModels();
  return (
    <main className="wrap section-pad">
      <h1>{COMPANIES.BAAN_KUNAPAP.brandName}</h1>
      {models.length === 0
        ? <p>กำลังอัปเดตแบบบ้าน</p>
        : <ul>{models.map(model => <li key={model.slug}>{model.name} ({model.code})</li>)}</ul>}
      <p>
        <a href={BKP_CONTACT.phoneHref}>โทร {BKP_CONTACT.phoneDisplay}</a> · <a href={BKP_CONTACT.lineUrl}>LINE {BKP_CONTACT.lineId}</a>
      </p>
    </main>
  );
}
