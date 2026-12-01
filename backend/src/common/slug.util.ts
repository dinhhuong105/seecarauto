import { Prisma } from "@prisma/client";

// Shared slug helpers (M03-02 Step 2) — one implementation for
// products/categories/brands, extracted from products.service.ts
// (M03-01 GAP-06) so the three modules never drift apart.
//
// Slug rules (API_SPEC §11.2, GAP-03 A — identical for all three):
// - Server-generated from `name` (lowercase, Vietnamese diacritics
//   stripped, joined with `-`); empty result means the name cannot
//   produce a slug -> the service rejects with 400.
// - Omitted slug -> auto-suffix `-2`, `-3`, ... via the unique
//   constraint + bounded retry (MAX_SLUG_ATTEMPTS = 10); exhausted
//   retries -> 503 SERVICE_UNAVAILABLE (never an infinite loop).
// - Explicit slug that collides -> 409 SLUG_DUPLICATE + `suggestedSlug`
//   (never silently suffixed — FR-019).
// - Rename never changes the slug (FR-017/BR-005).

export const MAX_SLUG_ATTEMPTS = 10;

/** Slug pattern from OpenAPI (lowercase letters/digits, `-` separated). */
export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * Slug from a name: NFD decomposition strips combining marks
 * (ơ -> o, ư -> u, ...), đ/Đ are not decomposable so they are replaced
 * explicitly, then lowercase + non-alphanumerics become `-`.
 * Returns "" when the name has no ASCII letter or digit.
 */
export function slugifyName(name: string): string {
  const ascii = name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D");
  return ascii
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Slug candidate for retry `attempt` (0-based): base, base-2, base-3... */
export function candidateSlug(baseSlug: string, attempt: number): string {
  return attempt === 0 ? baseSlug : `${baseSlug}-${attempt + 1}`;
}

/** Prisma P2002 unique-violation targets, or null when not a P2002. */
export function uniqueViolationTargets(error: unknown): string[] | null {
  if (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  ) {
    const target = (error.meta as { target?: unknown } | undefined)?.target;
    if (Array.isArray(target)) return target.map(String);
  }
  return null;
}

/** True when the error is a P2002 unique violation on the `slug` column. */
export function isSlugUniqueViolation(error: unknown): boolean {
  const targets = uniqueViolationTargets(error);
  return targets !== null && targets.includes("slug");
}

/**
 * First free `suggestedSlug` for an explicit-slug collision (GAP-03 A):
 * probes base-2, base-3, ... via `exists` (max MAX_SLUG_ATTEMPTS - 1
 * probes); falls back to `${baseSlug}-2` when every probe is taken.
 */
export async function suggestFreeSlug(
  baseSlug: string,
  exists: (slug: string) => Promise<boolean>,
): Promise<string> {
  for (let attempt = 1; attempt < MAX_SLUG_ATTEMPTS; attempt++) {
    const suggestion = candidateSlug(baseSlug, attempt);
    if (!(await exists(suggestion))) return suggestion;
  }
  return candidateSlug(baseSlug, 1);
}
