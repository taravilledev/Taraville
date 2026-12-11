import Link from "next/link";
import { sitePath } from "@/lib/site/site-path";

// Shown on narrow screens only (site.css).
export function MobileContactBar() {
  return <Link className="mobile-contact" href={`${sitePath("/")}#consultation`}>เริ่มคุยเรื่องบ้านของคุณ <span aria-hidden="true">↗</span></Link>;
}
