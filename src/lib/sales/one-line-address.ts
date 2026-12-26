type Parts = Partial<Record<"house_no" | "moo" | "soi" | "road" | "subdistrict" | "district" | "province", string>>;

/** The split address of a customer as the one line that receipts and summaries print. A part typed with its own word ("ต.", "ตำบล") keeps it. */
export function oneLineAddress(parts: Parts) {
  const isBangkok = /^(กรุงเทพ|กทม)/.test(parts.province?.trim() ?? "");
  const word = (value: string | undefined, name: string, short: RegExp) => { const text = value?.trim() ?? ""; return !text || text === "-" ? "" : short.test(text) ? text : `${name}${text}`; };
  return [word(parts.house_no, "", /^/), word(parts.moo, "หมู่ ", /^(หมู่|ม\.)/), word(parts.soi, "ซอย", /^(ซอย|ซ\.)/), word(parts.road, "ถนน", /^(ถนน|ถ\.)/),
    word(parts.subdistrict, isBangkok ? "แขวง" : "ตำบล", /^(ตำบล|แขวง|ต\.)/), word(parts.district, isBangkok ? "เขต" : "อำเภอ", /^(อำเภอ|เขต|อ\.)/),
    word(parts.province, isBangkok ? "" : "จังหวัด", /^(จังหวัด|จ\.)/)].filter(Boolean).join(" ");
}
