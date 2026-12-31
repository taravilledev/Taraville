import type { Issuer } from "./issuer-data";

/**
 * saveIssuer reads a missing field as false/empty, so every form posting to it must resend what it does not edit.
 * Test mode is not one of them: the database keeps it and no form can change it (ADR 0066).
 */
export function PreservedFlags({ issuer, keepApproval }: { issuer?: Issuer; keepApproval: boolean }) {
  return <>
    {keepApproval && issuer?.contract_text_approved && <input type="hidden" name="contract_text_approved" value="on" />}
  </>;
}

/** Every fact of the company, for a form that edits none of them. The parts of the address are left out: the database keeps what is not sent. */
export function PreservedFields({ issuer }: { issuer: Issuer }) {
  return <>
    {(["legal_name", "tax_id", "contact", "signer_name"] as const).map(key => <input key={key} type="hidden" name={key} value={issuer[key]} />)}
    {/* Text of several lines: an input would drop the line breaks. */}
    {(["address", "contract_text"] as const).map(key => <textarea key={key} hidden readOnly name={key} defaultValue={issuer[key]} />)}
    <PreservedFlags issuer={issuer} keepApproval={issuer.brand === "BAAN_KUNAPAP"} />
  </>;
}
