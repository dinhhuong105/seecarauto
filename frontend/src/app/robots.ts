import type { MetadataRoute } from "next";
import { SITE_URL } from "./vehicles/vehicle-seo";

/**
 * Robots (M04-07 Step 4, S4-C09; M07-S4-FIX-SEO-02): vehicle
 * pages AND their query-string variants (?year=, filters, page…)
 * stay crawlable so crawlers can actually see the meta noindex +
 * query-free canonical on those variants — blocking them in robots
 * would hide that signal. Only /search stays disallowed.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: ["/", "/vehicles"],
      disallow: ["/search"],
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
