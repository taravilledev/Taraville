import type { MetadataRoute } from "next";
import { getHouseModels } from "@/lib/site/house-models";
import { sitemapEntries, siteOrigin } from "@/lib/site/seo";

// Served at /sitemap.xml on the site host through the rewrite; empty until BKP_SITE_HOST is set.
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const origin = siteOrigin();
  if (!origin) return [];
  return sitemapEntries(origin, (await getHouseModels()).map(model => model.slug));
}
