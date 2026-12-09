import Link from "next/link";
import { BKP_CONTACT } from "@/lib/walkin/bkp-contact";

export function ContactActions({ callbackHref }: { callbackHref?: string }) {
  return (
    <div className="contact-actions">
      {callbackHref && <Link className="button" href={callbackHref}>ขอให้ติดต่อกลับ <span aria-hidden="true">→</span></Link>}
      <a className="button" href={BKP_CONTACT.phoneHref}>โทร {BKP_CONTACT.phoneDisplay} <span aria-hidden="true">↗</span></a>
      <a className="button" href={BKP_CONTACT.lineUrl}>LINE {BKP_CONTACT.lineId} <span aria-hidden="true">↗</span></a>
    </div>
  );
}
