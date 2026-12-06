import type { Prisma } from "@prisma/client";

// Make response mapping (M04-01 Step 1c) — Prisma rows to the
// API_SPEC §11.5 / OpenAPI contract shapes. List + detail share one
// MakeSummary: id, name, slug, logoUrl, isVisible. There is no
// `description` field on VehicleMake (unlike Brand).

export type MakeRow = Prisma.VehicleMakeGetPayload<Record<string, never>>;

export interface MakeSummaryView {
  id: string;
  name: string;
  slug: string;
  logoUrl: string | null;
  isVisible: boolean;
}

export function toMakeSummary(row: MakeRow): MakeSummaryView {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    logoUrl: row.logoUrl,
    isVisible: row.isVisible,
  };
}

/**
 * Audit snapshot (§2.6 pattern, products.mapper.ts): the same fields
 * for created/updated/deleted. No PII, token or secret — the audit
 * helper refuses credential-like keys anyway.
 */
export function toMakeAuditSnapshot(row: {
  id: string;
  name: string;
  slug: string;
  logoUrl: string | null;
  isVisible: boolean;
}): Record<string, unknown> {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    logoUrl: row.logoUrl,
    isVisible: row.isVisible,
  };
}
