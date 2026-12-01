import "reflect-metadata";
import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import {
  CreateBrandDto,
  ListAdminBrandsQueryDto,
  UpdateBrandDto,
} from "./brand.dto";
import {
  CreateCategoryDto,
  ListAdminCategoriesQueryDto,
  UpdateCategoryDto,
} from "../../categories/dto/category.dto";

// Categories/Brands DTO unit tests (M03-02 Step 2, GAP-03/GAP-11) —
// pure class-validator checks, no HTTP. Service-level rules (slug
// collision, parent existence, cycle) live in the services and are
// tested in the e2e spec.

describe("Category DTOs (unit)", () => {
  describe("CreateCategoryDto", () => {
    it("accepts { name } and trims the name", async () => {
      const dto = plainToInstance(CreateCategoryDto, {
        name: "  Lọc dầu  ",
      });
      expect(await validate(dto)).toEqual([]);
      expect(dto.name).toBe("Lọc dầu");
    });

    it("accepts an explicit slug, parentId, displayOrder and isVisible", async () => {
      expect(
        await validate(
          plainToInstance(CreateCategoryDto, {
            name: "Lọc dầu",
            slug: "loc-dau",
            parentId: "11111111-1111-4111-8111-111111111111",
            displayOrder: 3,
            isVisible: false,
          }),
        ),
      ).toEqual([]);
    });

    it("accepts parentId null (root category)", async () => {
      expect(
        await validate(
          plainToInstance(CreateCategoryDto, { name: "A", parentId: null }),
        ),
      ).toEqual([]);
    });

    it("rejects missing/empty/whitespace-only name and over-long name", async () => {
      expect(
        await validate(plainToInstance(CreateCategoryDto, {})),
      ).toHaveLength(1);
      const empty = await validate(
        plainToInstance(CreateCategoryDto, { name: "   " }),
      );
      expect(empty.length).toBeGreaterThan(0);
      const long = await validate(
        plainToInstance(CreateCategoryDto, { name: "x".repeat(256) }),
      );
      expect(long).toHaveLength(1);
      expect(long[0].property).toBe("name");
    });

    it("rejects an explicit slug that does not match the slug pattern", async () => {
      for (const slug of [
        "Loc-Dau",
        "loc_dau",
        "loc dau",
        "-loc-dau",
        "loc-dau-",
      ]) {
        const errors = await validate(
          plainToInstance(CreateCategoryDto, { name: "A", slug }),
        );
        expect(errors).toHaveLength(1);
        expect(errors[0].property).toBe("slug");
      }
    });

    it("rejects explicit null name/slug/displayOrder/isVisible (IsOptionalNonNullable)", async () => {
      for (const body of [
        { name: null },
        { name: "A", slug: null },
        { name: "A", displayOrder: null },
        { name: "A", isVisible: null },
      ]) {
        const errors = await validate(plainToInstance(CreateCategoryDto, body));
        expect(errors.length).toBeGreaterThan(0);
      }
    });

    it("rejects a non-UUID parentId and a negative displayOrder", async () => {
      const badParent = await validate(
        plainToInstance(CreateCategoryDto, { name: "A", parentId: "nope" }),
      );
      expect(badParent).toHaveLength(1);
      expect(badParent[0].property).toBe("parentId");
      const badOrder = await validate(
        plainToInstance(CreateCategoryDto, { name: "A", displayOrder: -1 }),
      );
      expect(badOrder).toHaveLength(1);
      expect(badOrder[0].property).toBe("displayOrder");
    });
  });

  describe("UpdateCategoryDto", () => {
    it("accepts an empty body and a parentId null (move to root)", async () => {
      expect(await validate(plainToInstance(UpdateCategoryDto, {}))).toEqual(
        [],
      );
      expect(
        await validate(plainToInstance(UpdateCategoryDto, { parentId: null })),
      ).toEqual([]);
    });
  });

  describe("ListAdminCategoriesQueryDto", () => {
    it("parses isVisible true/false from the query string", async () => {
      const yes = plainToInstance(ListAdminCategoriesQueryDto, {
        isVisible: "true",
      });
      expect(await validate(yes)).toEqual([]);
      expect(yes.isVisible).toBe(true);
      const no = plainToInstance(ListAdminCategoriesQueryDto, {
        isVisible: "false",
      });
      expect(await validate(no)).toEqual([]);
      expect(no.isVisible).toBe(false);
    });

    it("rejects a non-boolean isVisible value", async () => {
      const errors = await validate(
        plainToInstance(ListAdminCategoriesQueryDto, { isVisible: "yes" }),
      );
      expect(errors).toHaveLength(1);
      expect(errors[0].property).toBe("isVisible");
    });
  });
});

describe("Brand DTOs (unit)", () => {
  describe("CreateBrandDto", () => {
    it("accepts { name } and the full optional set", async () => {
      expect(
        await validate(
          plainToInstance(CreateBrandDto, {
            name: "AISIN",
            slug: "aisin",
            logoUrl: "https://cdn.seecarauto.vn/brands/aisin.png",
            description: "Phụ tùng chính hãng AISIN",
            isVisible: false,
          }),
        ),
      ).toEqual([]);
    });

    it("accepts logoUrl/description null (clear)", async () => {
      expect(
        await validate(
          plainToInstance(CreateBrandDto, {
            name: "A",
            logoUrl: null,
            description: null,
          }),
        ),
      ).toEqual([]);
    });

    it("rejects a non-URL logoUrl and an over-long logoUrl", async () => {
      const bad = await validate(
        plainToInstance(CreateBrandDto, { name: "A", logoUrl: "not-a-url" }),
      );
      expect(bad).toHaveLength(1);
      expect(bad[0].property).toBe("logoUrl");
      const long = await validate(
        plainToInstance(CreateBrandDto, {
          name: "A",
          logoUrl: `https://example.com/${"x".repeat(1020)}`,
        }),
      );
      expect(long).toHaveLength(1);
      expect(long[0].property).toBe("logoUrl");
    });

    it("rejects an over-long name and a bad explicit slug", async () => {
      const long = await validate(
        plainToInstance(CreateBrandDto, { name: "x".repeat(256) }),
      );
      expect(long).toHaveLength(1);
      const badSlug = await validate(
        plainToInstance(CreateBrandDto, { name: "A", slug: "Bad_Slug" }),
      );
      expect(badSlug).toHaveLength(1);
      expect(badSlug[0].property).toBe("slug");
    });
  });

  describe("UpdateBrandDto", () => {
    it("accepts an empty body", async () => {
      expect(await validate(plainToInstance(UpdateBrandDto, {}))).toEqual([]);
    });
  });

  describe("ListAdminBrandsQueryDto", () => {
    it("parses isVisible from the query string", async () => {
      const dto = plainToInstance(ListAdminBrandsQueryDto, {
        isVisible: "false",
        q: "aisin",
      });
      expect(await validate(dto)).toEqual([]);
      expect(dto.isVisible).toBe(false);
      expect(dto.q).toBe("aisin");
    });
  });
});
