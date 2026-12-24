/** A slip that has to be cancelled before the bill it took goods from. The page then leads to the next slip in `ids`, and last back to the bill. */
export const slipHref = (billId: string, ids: string[]) => `/stock/slips/${ids[0]}?bill=${billId}${ids.length > 1 ? `&next=${ids.slice(1).join(",")}` : ""}`;
