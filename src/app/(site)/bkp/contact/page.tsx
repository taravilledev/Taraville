import type { Metadata } from "next";
import Link from "next/link";
import { getHouseModels } from "@/lib/site/house-models";
import { siteOrigin } from "@/lib/site/seo";
import { sitePath } from "@/lib/site/site-path";
import { getWebNotice } from "@/lib/site/web-notice";
import { EnquiryForm } from "../_components/enquiry-form";

const description = "ฝากชื่อและเบอร์โทรไว้ เจ้าหน้าที่บ้านคุณภาพ เพชรบูรณ์ จะติดต่อกลับเพื่อปรึกษาเรื่องแบบบ้านและงบประมาณ";
export const metadata: Metadata = {
  title: "ขอให้ติดต่อกลับ", description,
  ...(siteOrigin() && { alternates: { canonical: sitePath("/contact") } }),
  openGraph: { title: "ขอให้ติดต่อกลับ", description, type: "website", locale: "th_TH" },
};

// Static shell: the notice and the model list are cached reads; ?model= is read in the client form inside Suspense.
export default async function ContactPage() {
  const [notice, models] = await Promise.all([getWebNotice(), getHouseModels()]);
  return (
    <div className="section-pad">
      <div className="wrap contact-page">
        <nav className="catalog-path" aria-label="เส้นทางหน้า">
          <Link href={sitePath("/")}>หน้าแรก</Link><span aria-hidden="true">/</span><span aria-current="page">ขอให้ติดต่อกลับ</span>
        </nav>
        <h1 className="catalog-title">ขอให้ติดต่อกลับ</h1>
        <p className="section-aside">ฝากชื่อและเบอร์โทรไว้ เจ้าหน้าที่จะติดต่อกลับเพื่อปรึกษาเรื่องแบบบ้าน ขนาดที่ดิน และงบประมาณ</p>
        <div className="contact-card">
          <EnquiryForm models={models.map(({ code, name }) => ({ code, name }))} followupLabel={notice.choices.followup_requested} noticeVersion={notice.version} />
        </div>
      </div>
    </div>
  );
}
