import Image from "next/image";
import Link from "next/link";
import { sitePath } from "@/lib/site/site-path";
import { BKP_CONTACT } from "@/lib/walkin/bkp-contact";
import { COMPANIES } from "@/lib/walkin/companies";
import { MobileMenu } from "./mobile-menu";

const brand = COMPANIES.BAAN_KUNAPAP;
const home = sitePath("/");
const consultation = `${home}#consultation`;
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
      <Link className="button small header-cta" href={consultation}>คุยเรื่องบ้านของคุณ <span aria-hidden="true">↗</span></Link>
      <MobileMenu>
        <nav aria-label="เมนูมือถือ">
          {NAV.map(item => <Link key={item.href} href={item.href}>{item.label}</Link>)}
          <Link href={consultation}>คุยเรื่องบ้านของคุณ</Link>
          <a href={BKP_CONTACT.phoneHref}>โทร {BKP_CONTACT.phoneDisplay}</a>
          <a href={BKP_CONTACT.lineUrl}>LINE {BKP_CONTACT.lineId}</a>
        </nav>
      </MobileMenu>
    </header>
  );
}
