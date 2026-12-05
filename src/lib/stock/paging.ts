export const PRODUCT_PAGE_SIZE = 50;

/** `?page=` as a positive integer; anything else is page 1. */
export const parsePage = (value: string) => (/^\d{1,6}$/.test(value) ? Number(value) : 1);

/** One page of `rows`; a page past the end is clamped to the last one, so a stale link still shows rows. */
export function paginate<T>(rows: T[], requested: number, size = PRODUCT_PAGE_SIZE) {
  const pageCount = Math.max(1, Math.ceil(rows.length / size));
  const page = Math.min(Math.max(1, requested), pageCount);
  const start = (page - 1) * size;
  return { rows: rows.slice(start, start + size), page, pageCount, total: rows.length, first: rows.length ? start + 1 : 0, last: Math.min(rows.length, start + size) };
}
