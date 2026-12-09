// `starting_price` arrives in baht (docs/sales/plan-website-content.md §5a); the site shows it in millions.
export function formatStartingPrice(baht: number): string {
  return `เริ่มต้น ${(baht / 1_000_000).toFixed(2)} ล้านบาท`;
}
