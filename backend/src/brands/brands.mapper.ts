import type { Prisma } from "@prisma/client";

// Brand response mapping (M03-02 Step 2) — Prisma rows to the
// API_SPEC §11.2 / OpenAPI contract shapes. List + detail share one
// BrandSummary (GAP-06 A): id, name, slug, logoUrl, description,
// isVisible.

export type BrandRow = Prisma.BrandGetPayload<Record<string, never>>;

export interface BrandSummaryView {
  id: string;
  name: string;
  slug: string;
  logoUrl: string | null;
  description: string | null;
  isVisible: boolean;
}

export function toBrandSummary(row: BrandRow): BrandSummaryView {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    logoUrl: row.logoUrl,
    description: row.description,
    isVisible: row.isVisible,
  };
}

/**
 * Audit snapshot (§2.6 pattern, products.mapper.ts): the same fields
 * for created/updated/deleted. No PII, token or secret — the audit
 * helper refuses credential-like keys anyway.
 */
export function toBrandAuditSnapshot(row: {
  id: string;
  name: string;
  slug: string;
  logoUrl: string | null;
  description: string | null;
  isVisible: boolean;
}): Record<string, unknown> {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    logoUrl: row.logoUrl,
    description: row.description,
    isVisible: row.isVisible,
  };
}
