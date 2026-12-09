import { BKP_CONTACT } from "@/lib/walkin/bkp-contact";

export function ContactActions() {
  return (
    <div className="contact-actions">
      <a className="button" href={BKP_CONTACT.phoneHref}>โทร {BKP_CONTACT.phoneDisplay} <span aria-hidden="true">↗</span></a>
      <a className="button" href={BKP_CONTACT.lineUrl}>LINE {BKP_CONTACT.lineId} <span aria-hidden="true">↗</span></a>
    </div>
  );
}
