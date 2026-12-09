// #108: a field the browser rejects otherwise gets the browser's own message, in the device language.
// Leaves a field alone when another component already set its own custom message.
type Field = {
  type: string; tagName: string; title?: string; min?: string; max?: string;
  validity: { valueMissing: boolean; customError: boolean; patternMismatch?: boolean; rangeUnderflow?: boolean; rangeOverflow?: boolean; stepMismatch?: boolean; badInput?: boolean };
};

export function validityMessage(field: Field): string | null {
  const validity = field.validity;
  if (validity.customError) return null;
  if (validity.valueMissing) {
    if (field.type === "checkbox") return "ติ๊กช่องนี้ก่อนบันทึก";
    if (field.type === "radio" || field.tagName === "SELECT") return "เลือกช่องนี้ก่อนบันทึก";
    return "กรอกช่องนี้ก่อนบันทึก";
  }
  // A pattern's `title` is the form's own Thai hint for the expected format.
  if (validity.patternMismatch) return field.title || "รูปแบบข้อมูลไม่ถูกต้อง";
  if (validity.rangeUnderflow) return `กรอกตั้งแต่ ${field.min} ขึ้นไป`;
  if (validity.rangeOverflow) return `กรอกไม่เกิน ${field.max}`;
  if (validity.stepMismatch || validity.badInput) return "กรอกตัวเลขให้ถูกต้อง";
  return null;
}
