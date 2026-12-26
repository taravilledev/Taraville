import { defineConfig } from "astro/config";
import starlight from "@astrojs/starlight";

// The built site goes to /out, which git and ESLint already ignore.
export default defineConfig({
  site: "https://taravilledev.github.io",
  base: "/Taraville",
  outDir: "../out/manual",
  integrations: [starlight({
    title: "คู่มือ Taraville",
    favicon: "/favicon.ico",
    locales: { root: { label: "ไทย", lang: "th" } },
    head: [{ tag: "meta", attrs: { name: "robots", content: "noindex" } }],
    sidebar: [{ label: "ฝั่งสต็อก", items: [{ autogenerate: { directory: "stock" } }] }],
  })],
});
