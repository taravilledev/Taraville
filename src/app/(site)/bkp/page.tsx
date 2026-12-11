import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { getHouseModels } from "@/lib/site/house-models";
import { siteOrigin } from "@/lib/site/seo";
import { sitePath } from "@/lib/site/site-path";
import { getWebNotice } from "@/lib/site/web-notice";
import { COMPANIES } from "@/lib/walkin/companies";
import { BudgetCatalog } from "./_components/budget-catalog";
import { ContactActions } from "./_components/contact-actions";
import { EmptyModels } from "./_components/empty-models";
import { EnquiryForm } from "./_components/enquiry-form";
import { HouseModelCardView } from "./_components/house-model-card";

const description = "บ้านคุณภาพ เพชรบูรณ์ ออกแบบและสร้างบ้านโดยสถาปนิก วิศวกร และผู้ควบคุมงานมืออาชีพ ดูแบบบ้านและปรึกษาทีมงานได้ทันที";
const origin = siteOrigin();
export const metadata: Metadata = {
  description,
  ...(origin && { alternates: { canonical: sitePath("/") } }),
  // The public file is /bkp/hero-real-home.jpg on every host (the rewrite leaves it alone).
  openGraph: { title: COMPANIES.BAAN_KUNAPAP.brandName, description, type: "website", locale: "th_TH", ...(origin && { images: [`${origin}/bkp/hero-real-home.jpg`] }) },
};

const WHY = [
  { image: "/bkp/why-experience.jpg", title: "Experience", text: "มีประสบการณ์ก่อสร้างบ้านมากกว่า 10 ปี" },
  { image: "/bkp/why-expertise.jpg", title: "Expertise", text: "สถาปนิกออกแบบบ้านจากประสบการณ์ใช้งานจริง โดยมีวิศวกรและผู้ควบคุมงานมืออาชีพดูแลการก่อสร้าง" },
  { image: "/bkp/why-quality.jpg", title: "Quality", text: "เลือกใช้วัสดุที่มีคุณภาพและได้มาตรฐาน" },
  { image: "/bkp/why-reliability.jpg", title: "Reliability", text: "แจกแจงรายละเอียดในใบเสนอราคาให้ชัดเจน และเสนอราคาตามงบประมาณของคุณ" },
  { image: "/bkp/why-warranty.jpg", title: "Warranty & Service", text: "มีการรับประกันและบริการหลังการก่อสร้าง" },
];

const PRINCIPLES = [
  { icon: "⌂", title: "เข้าใจชีวิตจริง", text: ["ใครอยู่ด้วยกัน ใช้พื้นที่อย่างไร", "และอยากให้บ้านรองรับอะไรในอนาคต"] },
  { icon: "↔", title: "มองที่ดินให้รอบด้าน", text: ["ดูขนาด ทิศทาง ทางเข้า และบริบท", "เพื่อเริ่มวางบ้านให้เหมาะกับพื้นที่"] },
  { icon: "▤", title: "คุยรายละเอียดให้ชัด", text: ["แบบ วัสดุ ขอบเขตงาน และงบประมาณ", "เลือกสิ่งที่คุณต้องการใช้ในบ้าน"] },
];

const STEPS = [
  { title: "เล่าเรื่องบ้านที่อยากได้", text: "แชร์ไลฟ์สไตล์ สมาชิกในบ้าน และงบที่ตั้งใจไว้" },
  { title: "มองความเป็นไปได้ของที่ดิน", text: "เตรียมตำแหน่งและขนาดที่ดิน เพื่อใช้คุยรายละเอียด" },
  { title: "ค่อย ๆ เติมรายละเอียดร่วมกัน", text: "ทบทวนแนวคิด ขอบเขตงาน และข้อมูลที่ต้องยืนยัน" },
];

const FAQ = [
  { q: "ยังไม่มีแบบบ้านในใจ เริ่มคุยได้ไหม?", a: "เริ่มเตรียมภาพที่ชอบและรายการสิ่งที่อยากมีในบ้านได้ก่อน ส่วนรายละเอียดบริการจริงจะต้องยืนยันกับทีมบ้านคุณภาพ" },
  { q: "ควรเตรียมข้อมูลอะไรบ้าง?", a: "ตำแหน่งและขนาดที่ดิน จำนวนคนในครอบครัว ห้องที่ต้องการ และงบประมาณคร่าว ๆ หากยังไม่ทราบทั้งหมด สามารถเริ่มจากสิ่งที่มีได้" },
];

export default async function BkpHomePage() {
  const [notice, models] = await Promise.all([getWebNotice(), getHouseModels()]);
  const cards = Object.fromEntries(models.map(model => [model.slug, <HouseModelCardView key={model.slug} model={model} />]));
  return (
    <>
      <section className="hero" aria-labelledby="hero-heading">
        <Image className="hero-image" src="/bkp/hero-real-home.jpg" alt="บ้านโมเดิร์นสองชั้นพร้อมสวนและที่จอดรถในช่วงเย็น" fill sizes="100vw" fetchPriority="high" />
        <div className="hero-shade" />
        <div className="hero-content wrap">
          <p className="eyebrow light">BAAN KUNAPAP · บ้านคุณภาพ เพชรบูรณ์</p>
          <h1 id="hero-heading">บ้านที่ดี<br />เริ่มจาก<span>ชีวิตคุณ</span></h1>
          <p className="hero-description">พื้นที่ของความสุขในทุกวัน<br />เริ่มออกแบบบ้านจากสิ่งที่ครอบครัวคุณต้องการ</p>
          <div className="hero-actions">
            <a className="button" href="#homes">ค้นหาแนวคิดบ้านของคุณ <span aria-hidden="true">↗</span></a>
            <a className="text-link light" href="#consultation">เริ่มคุยกับเรา <span aria-hidden="true">→</span></a>
          </div>
        </div>
        <div className="hero-footer wrap"><span>Build your house, Build your happiness</span></div>
      </section>

      <section className="intro wrap" aria-labelledby="intro-heading">
        <p className="eyebrow">A HOME THAT FITS YOU</p>
        <div className="intro-grid">
          <h2 id="intro-heading">ไม่ใช่แค่บ้านที่สวย<br />แต่เป็นบ้านที่<span className="accent">อยู่แล้วใช่</span></h2>
          <p>เช้าวันทำงาน มื้อเย็นพร้อมหน้า หรือวันหยุดที่ไม่ต้องออกไปไหน<br className="desktop-only" /> บ้านควรมีพื้นที่ให้ทุกช่วงเวลาของคุณ<br /><br />ลองเริ่มจากภาพบ้านที่ชอบ แล้วค่อย ๆ เติมรายละเอียด<br className="desktop-only" /> ให้พอดีกับที่ดิน งบประมาณ และชีวิตจริงของครอบครัว</p>
        </div>
      </section>

      <section id="homes" className="homes-section section-pad" aria-labelledby="homes-heading">
        <div className="wrap">
          <div className="section-top">
            <div><p className="eyebrow">FIND YOUR EVERYDAY</p><h2 id="homes-heading">จินตนาการบ้านในแบบคุณ</h2></div>
            <p className="section-aside">เลือกแบบบ้านในช่วงงบประมาณที่คุณสนใจ</p>
          </div>
          {models.length === 0 ? <EmptyModels /> : (
            <>
              <BudgetCatalog models={models} cards={cards} />
              <div className="catalog-footer"><Link className="button catalog-button" href={sitePath("/models")}>ดูแบบบ้านทั้งหมด <span aria-hidden="true">↗</span></Link></div>
              <p className="catalog-footer">ยังไม่เจอแบบที่ใช่? <a href="#consultation">เริ่มจากไอเดียของคุณก็ได้ <span aria-hidden="true">↗</span></a></p>
            </>
          )}
        </div>
      </section>

      <section id="approach" className="approach section-pad wrap" aria-labelledby="approach-heading">
        <div className="section-top">
          <div><p className="eyebrow">THE DETAILS THAT MATTER</p><h2 id="approach-heading">ก่อนเป็นบ้านที่คุณวางใจ</h2></div>
          <p className="section-aside">เรื่องสำคัญที่ควรคุยกัน<br />ตั้งแต่วันแรก</p>
        </div>
        <div className="principles">
          {PRINCIPLES.map(item => (
            <article key={item.title}>
              <span className="principle-icon" aria-hidden="true">{item.icon}</span>
              <h3>{item.title}</h3>
              <p>{item.text[0]}<br />{item.text[1]}</p>
            </article>
          ))}
        </div>
      </section>

      <section id="why-us" className="why-section section-pad" aria-labelledby="why-us-heading">
        <div className="wrap">
          <div className="section-top"><h2 id="why-us-heading">ทำไมถึงควรสร้างบ้านกับเรา</h2></div>
          <div className="why-grid">
            {WHY.map(item => (
              <details key={item.title} className="why-card">
                <summary>
                  <Image src={item.image} alt="" fill sizes="(max-width: 560px) 100vw, (max-width: 1149px) 50vw, 20vw" />
                  <span className="why-title" lang="en">{item.title}</span>
                </summary>
                <p className="why-description">{item.text}</p>
              </details>
            ))}
          </div>
          <p className="why-image-note">ภาพประกอบสร้างด้วย AI</p>
        </div>
      </section>

      <section id="process" className="process-section section-pad" aria-labelledby="process-heading">
        <div className="wrap process-grid">
          <div>
            <p className="eyebrow light">LET’S MAKE IT YOURS</p>
            <h2 id="process-heading">จาก “อยากมีบ้าน”<br />สู่ภาพบ้านที่ชัดขึ้น</h2>
            <p className="process-description">แนวทางการเริ่มต้นพูดคุย<br />เพื่อให้ทุกก้าวมีข้อมูลประกอบการตัดสินใจ</p>
            <a className="text-link light" href="#consultation">เริ่มก้าวแรกด้วยกัน <span aria-hidden="true">↗</span></a>
          </div>
          <ol className="steps">
            {STEPS.map((step, index) => (
              <li key={step.title}><span>{String(index + 1).padStart(2, "0")}</span><div><h3>{step.title}</h3><p>{step.text}</p></div></li>
            ))}
          </ol>
        </div>
      </section>

      <section className="faq section-pad wrap" aria-labelledby="faq-heading">
        <div className="faq-grid">
          <div><p className="eyebrow">GOOD QUESTIONS</p><h2 id="faq-heading">ก่อนเริ่มต้น<br />คุณอาจอยากรู้</h2></div>
          <div className="faq-list">
            {FAQ.map(item => <details key={item.q}><summary>{item.q}</summary><p>{item.a}</p></details>)}
          </div>
        </div>
      </section>

      <section id="consultation" className="consultation section-pad" aria-labelledby="consultation-heading">
        <div className="wrap consultation-grid">
          <div>
            <p className="eyebrow">YOUR HOME STARTS WITH A CONVERSATION</p>
            <h2 id="consultation-heading">บ้านในใจคุณ<br />หน้าตาเป็นแบบไหน?</h2>
            <p>เริ่มต้นจากเรื่องเล่าเล็ก ๆ ของครอบครัวคุณ<br />แล้วค่อยเปลี่ยนไอเดียให้เป็นภาพที่ชัดเจนขึ้น</p>
            <p className="contact-location">{COMPANIES.BAAN_KUNAPAP.brandName} · เพชรบูรณ์</p>
          </div>
          <div className="contact-card">
            <h3>เริ่มคุยเรื่องบ้านของคุณ</h3>
            <EnquiryForm models={models.map(({ code, name }) => ({ code, name }))} followupLabel={notice.choices.followup_requested} noticeVersion={notice.version} />
            <p className="form-note bottom-note">หรือติดต่อเราได้ทันที</p>
            <ContactActions />
          </div>
        </div>
      </section>
    </>
  );
}
