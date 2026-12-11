export type ProjectCost = { material: string; labour: string; other: string };

// Received money without 7% VAT (× 100/107), rounded half away from zero to the satang.
export function exVat(cents: bigint) {
  const twice = (cents < BigInt(0) ? -cents : cents) * BigInt(200);
  const rounded = (twice + BigInt(107)) / BigInt(214);
  return cents < BigInt(0) ? -rounded : rounded;
}

// ADR 0085. No cost (null) leaves the margin unknown, so received money never looks like profit.
export function costAmounts(cost: ProjectCost | null | undefined, received: bigint | null, isExVat: boolean) {
  const income = received === null ? null : isExVat ? exVat(received) : received;
  if (!cost) return { material: null, labour: null, otherCost: null, income: null, margin: null };
  const [material, labour, otherCost] = [BigInt(cost.material), BigInt(cost.labour), BigInt(cost.other)];
  return { material, labour, otherCost, income, margin: income === null ? null : income - material - labour - otherCost };
}

export function costColumns(isExVat: boolean) {
  return [
    ...(isExVat ? [{ key: "income", label: "เงินรับก่อน VAT", description: "รับสุทธิสะสมของโครงการที่มีต้นทุนแล้ว ถอด VAT 7% ออก" }] as const : []),
    { key: "material", label: "ต้นทุนวัสดุ", description: "ค่าวัสดุสะสมของโครงการ ก่อน VAT" },
    { key: "labour", label: "ต้นทุนค่าแรง", description: "บิลค่าแรงสะสมของโครงการ ก่อน VAT" },
    { key: "otherCost", label: "ต้นทุนอื่น", description: "ค่าใช้จ่ายอื่นสะสม ก่อน VAT หักส่วนลดท้ายบิลแล้ว" },
    { key: "margin", label: isExVat ? "เงินรับหักต้นทุน (ถอด VAT)" : "เงินรับหักต้นทุน",
      description: "รับสุทธิสะสมลบต้นทุนสะสม ไม่เปลี่ยนตามช่วงวันที่ โครงการที่ปิดแล้วคือกำไรขั้นต้น ช่องขีด (—) หมายถึงยังไม่มีต้นทุน" },
  ] as const;
}
