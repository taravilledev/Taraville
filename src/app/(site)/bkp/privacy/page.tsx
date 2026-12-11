import type { Metadata } from "next";
import Link from "next/link";
import { siteOrigin } from "@/lib/site/seo";
import { sitePath } from "@/lib/site/site-path";
import { getWebNotice } from "@/lib/site/web-notice";

export const metadata: Metadata = {
  title: "ประกาศความเป็นส่วนตัว",
  ...(siteOrigin() && { alternates: { canonical: sitePath("/privacy") } }),
};

export default async function PrivacyPage() {
  const notice = await getWebNotice();
  return (
    <div className="section-pad">
      <div className="wrap contact-page">
        <nav className="catalog-path" aria-label="เส้นทางหน้า">
          <Link href={sitePath("/")}>หน้าแรก</Link><span aria-hidden="true">/</span><span aria-current="page">ประกาศความเป็นส่วนตัว</span>
        </nav>
        <h1 className="catalog-title">ประกาศความเป็นส่วนตัว</h1>
        <p className="section-aside">{notice.company}</p>
        <div className="notice-body">
          {notice.sections.map(section => (
            <section key={section.heading}><h2>{section.heading}</h2><p>{section.text}</p></section>
          ))}
          <section>
            <h2>ติดต่อเรา</h2>
            <p>{notice.address}</p>
            <p>{notice.contact}</p>
          </section>
          <p className="form-note">ฉบับที่ {notice.version}</p>
        </div>
      </div>
    </div>
  );
}
