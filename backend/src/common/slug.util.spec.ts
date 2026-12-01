import { Prisma } from "@prisma/client";
import {
  candidateSlug,
  isSlugUniqueViolation,
  slugifyName,
  uniqueViolationTargets,
} from "./slug.util";

// Shared slug helper unit tests (M03-02 Step 2 — the slugify cases
// moved here verbatim from products.service.spec.ts, M03-01).

describe("slugifyName", () => {
  it("strips Vietnamese diacritics and joins with dashes", () => {
    expect(slugifyName("Bơm nước làm mát")).toBe("bom-nuoc-lam-mat");
    expect(slugifyName("Đèn pha LED")).toBe("den-pha-led");
    expect(slugifyName("Cảm biến ô-xy!!!")).toBe("cam-bien-o-xy");
    expect(slugifyName("  Lọc   dầu  ")).toBe("loc-dau");
  });

  it("returns empty string for names without letters or digits", () => {
    expect(slugifyName("!!!")).toBe("");
    expect(slugifyName("   ")).toBe("");
  });
});

describe("candidateSlug", () => {
  it("returns the base slug for attempt 0, then -2, -3, ...", () => {
    expect(candidateSlug("bom-nuoc", 0)).toBe("bom-nuoc");
    expect(candidateSlug("bom-nuoc", 1)).toBe("bom-nuoc-2");
    expect(candidateSlug("bom-nuoc", 9)).toBe("bom-nuoc-10");
  });
});

describe("uniqueViolationTargets / isSlugUniqueViolation", () => {
  function p2002(target: string[]) {
    return new Prisma.PrismaClientKnownRequestError(
      "Unique constraint failed",
      {
        code: "P2002",
        clientVersion: "6.19.3",
        meta: { target },
      },
    );
  }

  it("extracts P2002 targets and detects slug violations", () => {
    expect(uniqueViolationTargets(p2002(["slug"]))).toEqual(["slug"]);
    expect(isSlugUniqueViolation(p2002(["slug"]))).toBe(true);
    expect(isSlugUniqueViolation(p2002(["sku"]))).toBe(false);
  });

  it("returns null / false for non-P2002 errors", () => {
    expect(uniqueViolationTargets(new Error("boom"))).toBeNull();
    expect(isSlugUniqueViolation(new Error("boom"))).toBe(false);
  });
});
