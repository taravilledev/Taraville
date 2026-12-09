import type { NextConfig } from "next";

// Set to the BKP site's host to serve it at that host's root; unset = the site is only at /bkp (ADR 0081 §2).
const bkpSiteHost = process.env.BKP_SITE_HOST;

// Model images are served from the public website-media bucket and go through next/image (ADR 0081 §6).
// Every upload gets a new path, so a 31-day cache TTL is safe.
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ? new URL(process.env.NEXT_PUBLIC_SUPABASE_URL) : undefined;
const isLocalSupabase = supabaseUrl !== undefined && ["127.0.0.1", "localhost", "[::1]"].includes(supabaseUrl.hostname);

const nextConfig: NextConfig = {
  /* config options here */
  images: {
    minimumCacheTTL: 2678400,
    remotePatterns: supabaseUrl
      ? [{
          protocol: supabaseUrl.protocol === "http:" ? "http" : "https",
          hostname: supabaseUrl.hostname,
          port: supabaseUrl.port,
          pathname: "/storage/v1/object/public/website-media/**",
        }]
      : [],
    // The optimizer refuses private IPs; the local Supabase stack is one, so allow it for a local URL only.
    dangerouslyAllowLocalIP: isLocalSupabase,
  },
  cacheComponents: true,
  partialPrefetching: true,
  // Two root layouts and no top-level one: unmatched URLs need a global 404.
  experimental: { globalNotFound: true },
  async rewrites() {
    if (!bkpSiteHost) return [];
    return {
      // beforeFiles also catches /_next assets and public files, so those are left out of the match.
      beforeFiles: [{ source: "/:path((?!_next/|brand/|bkp/[^/]+\\.jpg|icon\\.png|favicon\\.ico).*)", has: [{ type: "host", value: bkpSiteHost }], destination: "/bkp/:path" }],
      afterFiles: [],
      fallback: [],
    };
  },
  turbopack: {
    rules: {
      "*.css": {
        // Keep CSS Modules on Next's native path so class exports are preserved.
        condition: { not: { path: "*.module.css" } },
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
