import type { Prisma } from "@prisma/client";
import {
  applySlugChange,
  findRedirect,
  redirectQueryString,
} from "./redirect.util";

// Redirect helper unit tests (M03-02 Step 2, GAP-04 A / FIX-M03-02-02).
// The transaction client is mocked; the flatten + upsert rules are real.

function makeTx(overrides: Partial<Record<string, jest.Mock>> = {}) {
  return {
    urlRedirect: {
      findMany: jest.fn().mockResolvedValue([]),
      update: jest.fn().mockResolvedValue({}),
      delete: jest.fn().mockResolvedValue({}),
      upsert: jest.fn().mockResolvedValue({}),
      findUnique: jest.fn().mockResolvedValue(null),
      ...overrides,
    },
  } as unknown as Prisma.TransactionClient;
}

describe("applySlugChange", () => {
  it("flattens rows pointing at the old slug, then upserts old -> new when published", async () => {
    const tx = makeTx({
      findMany: jest.fn().mockResolvedValue([
        { id: "r1", oldSlug: "a" },
        { id: "r2", oldSlug: "b" },
      ]),
    });
    await applySlugChange(tx, "CATEGORY", "cat-1", "c", "d", true);
    expect(tx.urlRedirect.findMany).toHaveBeenCalledWith({
      where: { entityType: "CATEGORY", entityId: "cat-1", newSlug: "c" },
      select: { id: true, oldSlug: true },
    });
    expect(tx.urlRedirect.update).toHaveBeenCalledTimes(2);
    expect(tx.urlRedirect.update).toHaveBeenCalledWith({
      where: { id: "r1" },
      data: { newSlug: "d" },
    });
    expect(tx.urlRedirect.delete).not.toHaveBeenCalled();
    expect(tx.urlRedirect.upsert).toHaveBeenCalledWith({
      where: { entityType_oldSlug: { entityType: "CATEGORY", oldSlug: "c" } },
      update: { entityId: "cat-1", newSlug: "d" },
      create: {
        entityType: "CATEGORY",
        entityId: "cat-1",
        oldSlug: "c",
        newSlug: "d",
      },
    });
  });

  it("deletes a row that would become a self-loop instead of updating it", async () => {
    const tx = makeTx({
      findMany: jest.fn().mockResolvedValue([{ id: "r1", oldSlug: "d" }]),
    });
    await applySlugChange(tx, "BRAND", "brand-1", "c", "d", true);
    expect(tx.urlRedirect.delete).toHaveBeenCalledWith({
      where: { id: "r1" },
    });
    expect(tx.urlRedirect.update).not.toHaveBeenCalled();
    expect(tx.urlRedirect.upsert).toHaveBeenCalled();
  });

  it("creates no redirect row when the slug was unpublished at PATCH time", async () => {
    const tx = makeTx({
      findMany: jest.fn().mockResolvedValue([{ id: "r1", oldSlug: "a" }]),
    });
    await applySlugChange(tx, "CATEGORY", "cat-1", "c", "d", false);
    // Flattening still runs (old URLs must not 301 to a dead slug),
    // but no new row is created for an unpublished slug.
    expect(tx.urlRedirect.update).toHaveBeenCalledTimes(1);
    expect(tx.urlRedirect.upsert).not.toHaveBeenCalled();
  });

  it("upserts nothing and flattens nothing when there is no chain", async () => {
    const tx = makeTx();
    await applySlugChange(tx, "BRAND", "brand-1", "c", "d", true);
    expect(tx.urlRedirect.update).not.toHaveBeenCalled();
    expect(tx.urlRedirect.delete).not.toHaveBeenCalled();
    expect(tx.urlRedirect.upsert).toHaveBeenCalledTimes(1);
  });
});

describe("findRedirect", () => {
  it("returns the row's entityId + newSlug", async () => {
    const tx = makeTx({
      findUnique: jest
        .fn()
        .mockResolvedValue({ entityId: "cat-1", newSlug: "d" }),
    });
    await expect(findRedirect(tx, "CATEGORY", "c")).resolves.toEqual({
      entityId: "cat-1",
      newSlug: "d",
    });
    expect(tx.urlRedirect.findUnique).toHaveBeenCalledWith({
      where: { entityType_oldSlug: { entityType: "CATEGORY", oldSlug: "c" } },
      select: { entityId: true, newSlug: true },
    });
  });

  it("returns null when there is no redirect row", async () => {
    const tx = makeTx();
    await expect(findRedirect(tx, "BRAND", "gone")).resolves.toBeNull();
  });
});

describe("redirectQueryString", () => {
  it("returns the raw query string verbatim, including the leading ?", () => {
    expect(
      redirectQueryString({
        originalUrl:
          "/api/v1/categories/e2e-a/products?page=2&limit=20&sort=newest",
      }),
    ).toBe("?page=2&limit=20&sort=newest");
  });

  it("returns an empty string when there is no query string", () => {
    expect(
      redirectQueryString({ originalUrl: "/api/v1/brands/e2e-a/products" }),
    ).toBe("");
  });

  it("returns an empty string when originalUrl is missing", () => {
    expect(redirectQueryString({})).toBe("");
  });
});
