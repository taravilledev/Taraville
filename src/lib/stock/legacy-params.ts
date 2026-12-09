// URL state of the legacy picker (/stock/catalog/legacy): which list, filter, order and page. Pure, so a check can run it under Node.
export const LEGACY_KINDS = ["product", "supplier"] as const;
export const LEGACY_STATUSES = ["undecided", "imported", "skipped", "all"] as const;
export const LEGACY_SORTS = ["most_bought", "recent", "name"] as const;
export type LegacyKind = (typeof LEGACY_KINDS)[number];
export type LegacyStatus = (typeof LEGACY_STATUSES)[number];
export type LegacySort = (typeof LEGACY_SORTS)[number];
// left: only products the old system still showed a positive balance for (B16b).
export type LegacyParams = { kind: LegacyKind; status: LegacyStatus; sort: LegacySort; search: string; left: boolean; page: number };

const pick = <T extends string>(allowed: readonly T[], value: unknown, fallback: T): T =>
  typeof value === "string" && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;

/** Anything unknown falls back to the default; a kind the caller may not use falls back to the first one they may. */
export function parseLegacyParams(raw: Record<string, unknown>, allowedKinds: readonly LegacyKind[]): LegacyParams {
  const page = typeof raw.page === "string" && /^\d{1,6}$/.test(raw.page) ? Math.max(1, Number(raw.page)) : 1;
  return {
    kind: pick(allowedKinds, raw.kind, allowedKinds[0] ?? "product"),
    status: pick(LEGACY_STATUSES, raw.status, "undecided"),
    sort: pick(LEGACY_SORTS, raw.sort, "most_bought"),
    search: typeof raw.q === "string" ? raw.q.trim().slice(0, 200) : "",
    left: raw.left === "1",
    page,
  };
}

/** Defaults are left out, so the plain page keeps a plain URL. */
export function legacyHref(params: LegacyParams, patch: Partial<LegacyParams> = {}): string {
  const next = { ...params, ...patch };
  const query = new URLSearchParams({ kind: next.kind });
  if (next.status !== "undecided") query.set("status", next.status);
  if (next.sort !== "most_bought") query.set("sort", next.sort);
  if (next.search) query.set("q", next.search);
  if (next.left) query.set("left", "1");
  if (next.page > 1) query.set("page", String(next.page));
  return `/stock/catalog/legacy?${query}`;
}
