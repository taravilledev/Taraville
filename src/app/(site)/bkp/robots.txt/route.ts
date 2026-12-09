import { robotsTxt, siteOrigin } from "@/lib/site/seo";

// A root robots.ts would also serve the back office, so the site's robots.txt is a route handler under /bkp (mapped from /robots.txt by the host rewrite).
export function GET() {
  return new Response(robotsTxt(siteOrigin()), { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
