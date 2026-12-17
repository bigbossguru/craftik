import type { MetadataRoute } from "next";

import { TOOLS } from "@/features/tools/tools";
import { SITE_URL } from "@/shared/site";

export const dynamic = "force-static";

export default function sitemap(): MetadataRoute.Sitemap {
  const paths = ["", ...TOOLS.filter((t) => t.ready).map((t) => `/${t.slug}`), "/privacy"];
  return paths.map((path) => ({ url: `${SITE_URL}${path}`, changeFrequency: "monthly", priority: path ? 0.8 : 1 }));
}
