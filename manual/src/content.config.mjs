import { defineCollection } from "astro:content";
import { z } from "astro/zod";
import { docsLoader } from "@astrojs/starlight/loaders";
import { docsSchema } from "@astrojs/starlight/schema";

// covers: the app folders whose screens the page describes. tasks: the project tasks it explains. notLabels: bold words that are not on a screen. Read by scripts/manual/check.mts.
const extend = z.object({ covers: z.array(z.string()).default([]), tasks: z.array(z.string()).default([]), notLabels: z.array(z.string()).default([]) });
export const collections = { docs: defineCollection({ loader: docsLoader(), schema: docsSchema({ extend }) }) };
