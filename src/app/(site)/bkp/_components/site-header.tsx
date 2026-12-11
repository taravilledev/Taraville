import Image from "next/image";
import Link from "next/link";
import { sitePath } from "@/lib/site/site-path";
import { BKP_CONTACT } from "@/lib/walkin/bkp-contact";
import { COMPANIES } from "@/lib/walkin/companies";

const brand = COMPANIES.BAAN_KUNAPAP;
const home = sitePath("/");
const contact = sitePath("/contact");
const NAV = [
  { href: sitePath("/models"), label: "แบบบ้านทั้งหมด" },
  { href: `${home}#approach`, label: "เรื่องที่เราใส่ใจ" },
  { href: `${home}#why-us`, label: "ทำไมต้องสร้างกับเรา" },
  { href: `${home}#process`, label: "เริ่มต้นสร้างบ้าน" },
];

export function SiteHeader() {
  return (
    <header className="site-header">
      <Link className="brand" href={home} aria-label={`${brand.brandName} หน้าแรก`}>
        <span className="brand-symbol"><Image src={brand.logo} alt="" width={1800} height={1200} sizes="142px" /></span>
        <span><strong>{brand.brandName}</strong><small>QUALITY HOME · PHETCHABUN</small></span>
      </Link>
      <nav className="desktop-nav" aria-label="เมนูหลัก">
        {NAV.map(item => <Link key={item.href} href={item.href}>{item.label}</Link>)}
      </nav>
      <div className="header-cta">
        <Link className="button small" href={contact}>ขอให้ติดต่อกลับ</Link>
        <a className="button small" href={BKP_CONTACT.phoneHref}>โทร {BKP_CONTACT.phoneDisplay}</a>
        <a className="button small" href={BKP_CONTACT.lineUrl}>LINE</a>
      </div>
      <details className="mobile-menu">
        <summary>เมนู <span aria-hidden="true">☰</span></summary>
        <nav aria-label="เมนูมือถือ">
          {NAV.map(item => <Link key={item.href} href={item.href}>{item.label}</Link>)}
          <Link href={contact}>ขอให้ติดต่อกลับ</Link>
          <a href={BKP_CONTACT.phoneHref}>โทร {BKP_CONTACT.phoneDisplay}</a>
          <a href={BKP_CONTACT.lineUrl}>LINE {BKP_CONTACT.lineId}</a>
        </nav>
      </details>
    </header>
  );
}
