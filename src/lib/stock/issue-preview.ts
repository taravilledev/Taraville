// Advisory FIFO preview for the issue form. The server decides (stock_issue); this only shows what it will probably take.
// Quantities are kept in thousandths (integers) so 0.1 + 0.2 never drifts.
export type PreviewLot = { id: string; doc: string | null; fifoAt: string; open: string; unitCostCents?: string };
export type Piece = { lot: PreviewLot; take: number };

export const toMilli = (text: string) => Math.round(Number(text) * 1000);
export const fromMilli = (milli: number, decimals: number) => (milli / 1000).toFixed(decimals);

/** `lots` must already be in FIFO order (stock_open_lots returns them so). A manual Lot takes from that Lot only, no spill-over. */
export function previewIssue(lots: PreviewLot[], quantity: string, manualLotId: string) {
  const wanted = toMilli(quantity);
  const pool = manualLotId ? lots.filter(lot => lot.id === manualLotId) : lots;
  const available = pool.reduce((sum, lot) => sum + toMilli(lot.open), 0);
  const pieces: Piece[] = [];
  let remaining = Number.isFinite(wanted) && wanted > 0 ? wanted : 0;
  for (const lot of pool) {
    if (remaining <= 0) break;
    const take = Math.min(toMilli(lot.open), remaining);
    pieces.push({ lot, take });
    remaining -= take;
  }
  return { pieces, short: remaining > 0, available };
}

/** Cost estimate in satang from the rounded unit cost of each Lot; the real figure is the Lot's proportional share. */
export const estimateCents = (pieces: Piece[]) =>
  pieces.every(piece => piece.lot.unitCostCents !== undefined)
    ? pieces.reduce((sum, piece) => sum + Math.round(Number(piece.lot.unitCostCents) * piece.take / 1000), 0) : null;
