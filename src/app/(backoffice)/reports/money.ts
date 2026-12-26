import { displayAmount } from "../summary/summary-model";

/** A dash for nothing, so the eye finds the amounts in a wide table. */
export const amount = (cents: string) => cents === "0" ? "–" : displayAmount(cents);
export const count = (value: number) => value === 0 ? "–" : value.toLocaleString("th-TH");

export const csvResponse = (lines: string[][], name: string) => new Response(`\uFEFF${lines.map(line => line.join(",")).join("\r\n")}\r\n`, { headers: {
  "Content-Type": "text/csv; charset=utf-8", "Cache-Control": "private, no-store", "Content-Disposition": `attachment; filename="${name}.csv"`,
} });
export const errorResponse = (body: string, status: number) => new Response(body, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
