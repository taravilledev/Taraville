import type { Metadata } from "next";
import Link from "next/link";
import { getHouseModels } from "@/lib/site/house-models";
import { siteOrigin } from "@/lib/site/seo";
import { sitePath } from "@/lib/site/site-path";
import { EmptyModels } from "../_components/empty-models";
import { HouseModelCardView } from "../_components/house-model-card";
import { ModelsCatalog } from "../_components/models-catalog";

const description = "รวมแบบบ้านจากบ้านคุณภาพ เพชรบูรณ์ เลือกดูแบบบ้าน จำนวนห้อง และขนาดที่ดินที่เหมาะกับคุณ";
export const metadata: Metadata = {
  title: "แบบบ้าน", description,
  // shortcut: canonical is emitted only when BKP_SITE_HOST is set; a relative one on a /bkp preview would resolve against localhost
  ...(siteOrigin() && { alternates: { canonical: sitePath("/models") } }),
  openGraph: { title: "แบบบ้าน", description, type: "website", locale: "th_TH" },
};

export default async function ModelsPage() {
  const models = await getHouseModels();
  const cards = Object.fromEntries(models.map(model => [model.slug, <HouseModelCardView key={model.slug} model={model} />]));
  return (
    <div className="homes-section section-pad">
      <div className="wrap">
        <nav className="catalog-path" aria-label="เส้นทางหน้า">
          <Link href={sitePath("/")}>หน้าแรก</Link><span aria-hidden="true">/</span><span aria-current="page">แบบบ้านทั้งหมด</span>
        </nav>
        <div className="section-top">
          <div>
            <h1 className="catalog-title">ค้นหาแบบบ้าน</h1>
            <p className="section-aside">เลือกแบบบ้านที่เหมาะกับการใช้ชีวิตของคุณ</p>
          </div>
        </div>
        {models.length === 0 ? <EmptyModels /> : <ModelsCatalog models={models} cards={cards} />}
      </div>
    </div>
  );
}
