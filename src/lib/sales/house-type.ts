/** The property types printed on the owner's Taraville receipt form, in its order. */
export const propertyTypes = ["บ้านเดี่ยวชั้นเดียว", "บ้านเดี่ยว 2 ชั้น", "ทาวน์โฮม 2 ชั้น", "สาธารณูปโภค", "อื่นๆ .............."] as const;

const plain = (text: string) => text.replace(/\s+/g, "");
/** The box to tick for a house, when its name says one of the form's types; otherwise none, and staff tick the paper by hand. */
export const propertyTypeOf = (houseName: string | null | undefined) =>
  houseName ? propertyTypes.find(type => plain(houseName).includes(plain(type))) : undefined;
