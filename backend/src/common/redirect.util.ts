import type { Prisma, RedirectEntity } from "@prisma/client";

// Shared redirect helpers (M03-02 Step 2, GAP-04 A) — the url_redirects
// table is shared by categories/brands (and later articles), so the
// flatten + upsert rules live in exactly one place.
//
// Rules:
// - A redirect row is created ONLY when the slug was published at PATCH
//   time (isVisible = true); an unpublished slug change creates no row.
// - On every slug change, existing rows of THIS entity that point at
//   the old slug are flattened to the new slug (the oldest URL still
//   reaches the newest one, never two hops). A row that would become a
//   self-loop (oldSlug === newSlug) is deleted instead of updated.
// - Upsert never 409s the admin's slug change (REDIRECT_DUPLICATE is
//   never thrown for a slug change — a collision with another entity's
//   old row is resolved by overwriting it: the old URL now means this
//   entity's old URL, which is the correct redirect target anyway).

/**
 * Applies a slug change inside the caller's transaction: flattens this
 * entity's redirect chain, then (when the slug was published) upserts
 * the oldSlug -> newSlug row.
 */
export async function applySlugChange(
  tx: Prisma.TransactionClient,
  entityType: RedirectEntity,
  entityId: string,
  oldSlug: string,
  newSlug: string,
  wasPublished: boolean,
): Promise<void> {
  const pointingAtOld = await tx.urlRedirect.findMany({
    where: { entityType, entityId, newSlug: oldSlug },
    select: { id: true, oldSlug: true },
  });
  for (const row of pointingAtOld) {
    if (row.oldSlug === newSlug) {
      // Would become a self-loop (slug changed back) — drop the row.
      await tx.urlRedirect.delete({ where: { id: row.id } });
    } else {
      await tx.urlRedirect.update({
        where: { id: row.id },
        data: { newSlug },
      });
    }
  }
  if (!wasPublished) return;
  await tx.urlRedirect.upsert({
    where: { entityType_oldSlug: { entityType, oldSlug } },
    update: { entityId, newSlug },
    create: { entityType, entityId, oldSlug, newSlug },
  });
}

/** Finds the redirect row for an old slug, or null when there is none. */
export async function findRedirect(
  tx: Prisma.TransactionClient,
  entityType: RedirectEntity,
  oldSlug: string,
): Promise<{ entityId: string; newSlug: string } | null> {
  const row = await tx.urlRedirect.findUnique({
    where: { entityType_oldSlug: { entityType, oldSlug } },
    select: { entityId: true, newSlug: true },
  });
  return row;
}

/**
 * The raw query string (including the leading "?") of an incoming
 * request, or "" when there is none. A 301 redirect target keeps the
 * caller's query string verbatim (FIX-BE-01) — rebuilding it from the
 * validated DTO would drop unknown params and re-encode values.
 */
export function redirectQueryString(req: { originalUrl?: string }): string {
  const url = req.originalUrl ?? "";
  const q = url.indexOf("?");
  return q === -1 ? "" : url.slice(q);
}
