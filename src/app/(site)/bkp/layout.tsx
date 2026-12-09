import type { Metadata } from "next";
import localFont from "next/font/local";
import { COMPANIES } from "@/lib/walkin/companies";
import { MobileContactBar } from "./_components/mobile-contact-bar";
import { SiteFooter } from "./_components/site-footer";
import { SiteHeader } from "./_components/site-header";
import "./tokens.css";
import "./site.css";

// Thai-only subsets, as in the prototype; Latin falls back to the system stack in --font-body.
const sarabun = localFont({
  src: [
    { path: "./fonts/sarabun-thai-regular.woff2", weight: "400", style: "normal" },
    { path: "./fonts/sarabun-thai-semibold.woff2", weight: "600 800", style: "normal" },
  ],
  declarations: [{ prop: "unicode-range", value: "U+E00-E7F" }],
  display: "swap",
  variable: "--font-sarabun",
});

const brandName = COMPANIES.BAAN_KUNAPAP.brandName;
export const metadata: Metadata = {
  title: { default: brandName, template: `%s · ${brandName}` },
  robots: { index: false, follow: false }, // ponytail: noindex until go-live — lifted in plan phase 5
};

export default function BkpLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="th" className={sarabun.variable}>
      <body>
        <a className="skip-link" href="#main">ข้ามไปเนื้อหา</a>
        <SiteHeader />
        <main id="main">{children}</main>
        <SiteFooter />
        <MobileContactBar />
      </body>
    </html>
  );
}
