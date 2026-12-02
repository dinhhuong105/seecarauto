// Meilisearch filter building (M03-08, Step 2 plan §4A — FIX-02).
// Pure functions — no Nest, no Meilisearch. There is no precedent in the
// repo for building a Meilisearch filter string (listProducts() filters
// with Prisma `where` on PostgreSQL), so the escaping rule is defined
// here and unit-tested here.
//
// Meilisearch filter syntax: a string literal is wrapped in double
// quotes. A value is escaped by doubling backslashes first, then
// escaping double quotes — the whole value stays ONE literal, so an
// input such as `x" OR status = "PUBLISHED` can never inject a second
// filter condition.

export function escapeMeilisearchFilterValue(value: string): string {
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

export interface SearchFilterQuery {
  categorySlug?: string;
  brandSlug?: string;
  vehicleApplicationId?: string;
}

/**
 * Builds the Meilisearch filter (array form — elements are ANDed).
 * Always includes `status = "PUBLISHED"` (defence against stale
 * documents left in the index). The vehicle condition is added only
 * when BOTH the query carries a vehicleApplicationId AND the FR-039
 * gate is open (see search.service.ts — the gate stays closed in
 * M03-08).
 */
export function buildSearchFilter(
  query: SearchFilterQuery,
  vehicleHardFilterEnabled: boolean,
): string[] {
  const filter: string[] = [`status = "PUBLISHED"`];
  if (query.categorySlug !== undefined) {
    filter.push(
      `categorySlug = ${escapeMeilisearchFilterValue(query.categorySlug)}`,
    );
  }
  if (query.brandSlug !== undefined) {
    filter.push(`brandSlug = ${escapeMeilisearchFilterValue(query.brandSlug)}`);
  }
  if (query.vehicleApplicationId !== undefined && vehicleHardFilterEnabled) {
    filter.push(
      `vehicleApplicationIds = ${escapeMeilisearchFilterValue(query.vehicleApplicationId)}`,
    );
  }
  return filter;
}
