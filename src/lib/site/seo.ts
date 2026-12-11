// Pure SEO helpers for the public sites (ADR 0081 §8). The origin exists only once BKP_SITE_HOST is set.
export function siteOrigin(host = process.env.BKP_SITE_HOST): string | undefined {
  return host ? `https://${host}` : undefined;
}

// First `max` characters of the text on one line, ending in an ellipsis when cut.
export function describe(text: string, max = 150): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length <= max ? flat : `${flat.slice(0, max - 1).trimEnd()}…`;
}

export function sitemapEntries(origin: string | undefined, slugs: string[]): { url: string }[] {
  if (!origin) return [];
  return ["/", "/models", "/contact", "/privacy", ...slugs.map(slug => `/models/${slug}`)].map(path => ({ url: path === "/" ? origin : `${origin}${path}` }));
}

export function robotsTxt(origin: string | undefined): string {
  return ["User-agent: *", "Allow: /", ...(origin ? [`Sitemap: ${origin}/sitemap.xml`] : [])].join("\n") + "\n";
}

// `<` escaped so a value can never close the script tag (docs: json-ld guide).
export function jsonLdString(data: Record<string, unknown>): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}
