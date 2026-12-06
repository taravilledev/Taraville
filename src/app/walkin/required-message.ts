// #108: a missing required field otherwise gets the browser's own message, in the device language.
// Leaves a field alone when another component already set its own custom message.
type Field = { type: string; tagName: string; validity: { valueMissing: boolean; customError: boolean } };

export function requiredMessage(field: Field): string | null {
  if (!field.validity.valueMissing || field.validity.customError) return null;
  if (field.type === "checkbox") return "ติ๊กช่องนี้ก่อนบันทึก";
  if (field.type === "radio" || field.tagName === "SELECT") return "เลือกช่องนี้ก่อนบันทึก";
  return "กรอกช่องนี้ก่อนบันทึก";
}
