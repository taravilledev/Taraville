import type { NextConfig } from "next";

// Set to the BKP site's host to serve it at that host's root; unset = the site is only at /bkp (ADR 0081 §2).
const bkpSiteHost = process.env.BKP_SITE_HOST;

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // Two root layouts and no top-level one: unmatched URLs need a global 404.
  experimental: { globalNotFound: true },
  async rewrites() {
    if (!bkpSiteHost) return [];
    return {
      // beforeFiles also catches /_next assets and public files, so those are left out of the match.
      beforeFiles: [{ source: "/:path((?!_next/|brand/|icon\\.png|favicon\\.ico).*)", has: [{ type: "host", value: bkpSiteHost }], destination: "/bkp/:path" }],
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
