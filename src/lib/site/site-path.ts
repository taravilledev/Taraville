// On the site host the rewrite maps `/` to `/bkp`, so links stay unprefixed there; on a /bkp preview they need the prefix (ADR 0081 §2).
export function sitePath(path: string): string {
  if (process.env.BKP_SITE_HOST) return path;
  return path === "/" ? "/bkp" : `/bkp${path}`;
}
