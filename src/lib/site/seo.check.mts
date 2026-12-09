import assert from "node:assert/strict";

const { describe, sitemapEntries, robotsTxt, jsonLdString, siteOrigin } = await import(new URL("./seo.ts", import.meta.url).href) as typeof import("./seo");

assert.equal(describe("  สั้น\n ๆ  "), "สั้น ๆ");
assert.equal(describe("x".repeat(150)), "x".repeat(150));
assert.equal(describe("x".repeat(151)), `${"x".repeat(149)}…`);
assert.equal(siteOrigin(""), undefined);
assert.equal(siteOrigin("bkp.example"), "https://bkp.example");
assert.deepEqual(sitemapEntries(undefined, ["c102"]), []);
assert.deepEqual(sitemapEntries("https://h", ["c102", "m201"]).map(entry => entry.url), ["https://h", "https://h/models", "https://h/contact", "https://h/privacy", "https://h/models/c102", "https://h/models/m201"]);
assert.equal(robotsTxt(undefined), "User-agent: *\nAllow: /\n");
assert.equal(robotsTxt("https://h"), "User-agent: *\nAllow: /\nSitemap: https://h/sitemap.xml\n");
assert.equal(jsonLdString({ a: "</script>" }).includes("<"), false);
console.log("seo.check ok");
