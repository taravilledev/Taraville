import Link from "next/link";
import { sitePath } from "@/lib/site/site-path";
import { ContactActions } from "./_components/contact-actions";

// notFound() inside the site (e.g. a hidden House Model) renders here, inside the site layout.
export default function SiteNotFound() {
  return (
    <div className="section-pad">
      <div className="wrap empty-results">
        <h1 className="catalog-title">ไม่พบหน้านี้</h1>
        <p>แบบบ้านนี้อาจไม่ได้เปิดแสดงแล้ว หรือลิงก์ไม่ถูกต้อง</p>
        <p><Link className="button" href={sitePath("/")}>กลับหน้าหลัก</Link></p>
        <p className="catalog-footer"><Link href={sitePath("/models")}>ดูแบบบ้านทั้งหมด</Link></p>
        <ContactActions />
      </div>
    </div>
  );
}
