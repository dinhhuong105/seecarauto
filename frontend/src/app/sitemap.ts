import type { MetadataRoute } from "next";
import { listVehicleMakes } from "../lib/vehicles-api";
import { SITE_URL } from "./vehicles/vehicle-seo";

/**
 * Sitemap (M04-07 Step 4, S4-C09) — deliberately limited to `/`,
 * `/vehicles` and one page per visible make.
 *
 * GAP: model pages belong here only when the model provably has at
 * least one PUBLISHED product attached via fitment, but there is no
 * public endpoint listing models-with-products yet. Until that
 * endpoint exists we do NOT guess: no model URLs (690 thin pages),
 * no year URLs (4.304). Add model entries only from that proof.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const entries: MetadataRoute.Sitemap = [
    { url: `${SITE_URL}/`, changeFrequency: "weekly", priority: 1 },
    {
      url: `${SITE_URL}/vehicles`,
      changeFrequency: "weekly",
      priority: 0.9,
    },
  ];
  try {
    const makes = await listVehicleMakes({ cache: "no-store" });
    for (const make of makes) {
      entries.push({
        url: `${SITE_URL}/vehicles/${make.slug}`,
        changeFrequency: "weekly",
        priority: 0.8,
      });
    }
  } catch {
    // API unavailable: serve the static entries rather than a 500
    // sitemap; make pages return on the next crawl once the API is up.
  }
  return entries;
}
