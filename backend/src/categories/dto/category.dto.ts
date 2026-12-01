import { Transform, Type } from "class-transformer";
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Min,
  MinLength,
} from "class-validator";
import { AvailabilityStatus } from "@prisma/client";
import { SLUG_PATTERN } from "../../common/slug.util";
import { IsOptionalNonNullable } from "../../products/dto/optional-non-nullable.decorator";
import {
  PRODUCT_SORTS,
  type ProductSort,
} from "../../products/dto/list-products-query.dto";

// POST /api/v1/categories body (API_SPEC §11.2, OpenAPI createCategory,
// M03-02 GAP-03/GAP-11). `slug` is optional — omitted means the server
// generates it from `name` (+ auto-suffix on collision); an explicit
// slug must match SLUG_PATTERN and collides -> 409 SLUG_DUPLICATE +
// suggestedSlug (never silently suffixed). `parentId` null/absent =
// root category; a non-null parentId must be a UUID (existence is
// checked by the service -> 400 when missing).

export class CreateCategoryDto {
  @IsString({ message: "Tên danh mục phải là chuỗi." })
  @MinLength(1, { message: "Tên danh mục không được để trống." })
  @MaxLength(255, { message: "Tên danh mục tối đa 255 ký tự." })
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  name!: string;

  @IsOptionalNonNullable()
  @IsString({ message: "Slug phải là chuỗi." })
  @Matches(SLUG_PATTERN, {
    message: "Slug chỉ gồm chữ thường, số và dấu gạch ngang.",
  })
  slug?: string;

  @IsOptional()
  @IsUUID("4", { message: "parentId phải là UUID." })
  parentId?: string | null;

  @IsOptionalNonNullable()
  @IsInt({ message: "displayOrder phải là số nguyên." })
  @Min(0, { message: "displayOrder không được âm." })
  displayOrder?: number;

  @IsOptionalNonNullable()
  @IsBoolean({ message: "isVisible phải là boolean." })
  isVisible?: boolean;
}

export class UpdateCategoryDto {
  @IsOptionalNonNullable()
  @IsString({ message: "Tên danh mục phải là chuỗi." })
  @MinLength(1, { message: "Tên danh mục không được để trống." })
  @MaxLength(255, { message: "Tên danh mục tối đa 255 ký tự." })
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  name?: string;

  @IsOptionalNonNullable()
  @IsString({ message: "Slug phải là chuỗi." })
  @Matches(SLUG_PATTERN, {
    message: "Slug chỉ gồm chữ thường, số và dấu gạch ngang.",
  })
  slug?: string;

  // null = move to root; omitted = no change. @IsOptional skips both
  // null and undefined, so only a non-null string is UUID-checked.
  @IsOptional()
  @IsUUID("4", { message: "parentId phải là UUID." })
  parentId?: string | null;

  @IsOptionalNonNullable()
  @IsInt({ message: "displayOrder phải là số nguyên." })
  @Min(0, { message: "displayOrder không được âm." })
  displayOrder?: number;

  @IsOptionalNonNullable()
  @IsBoolean({ message: "isVisible phải là boolean." })
  isVisible?: boolean;
}

/** Parses a "true"/"false" query string into a boolean (other values fail @IsBoolean -> 400). */
export function toQueryBoolean(value: unknown): unknown {
  if (value === "true") return true;
  if (value === "false") return false;
  return value;
}

export class ListAdminCategoriesQueryDto {
  @IsOptional()
  @Transform(({ value }) => toQueryBoolean(value))
  @IsBoolean({ message: "isVisible phải là true hoặc false." })
  isVisible?: boolean;

  // UUID to filter by parent; the literal "null" filters root
  // categories (parentId IS NULL) — resolved by the service.
  @IsOptional()
  @IsString({ message: "parentId phải là chuỗi." })
  parentId?: string;

  @IsOptional()
  @IsString({ message: "q phải là chuỗi." })
  q?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: "page phải là số nguyên." })
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: "limit phải là số nguyên." })
  limit?: number;
}

/**
 * GET /categories/{slug}/products query (OpenAPI listCategoryProducts):
 * exactly GET /products with categorySlug fixed (API_SPEC §11.2) —
 * the cross filter is brandSlug here; no `q` (not in the contract).
 * Validators mirror ListProductsQueryDto field for field.
 */
export class ListCategoryProductsQueryDto {
  @IsOptional()
  @IsString({ message: "brandSlug phải là chuỗi." })
  brandSlug?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: "minPrice phải là số nguyên." })
  @Min(0, { message: "minPrice không được âm." })
  minPrice?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: "maxPrice phải là số nguyên." })
  @Min(0, { message: "maxPrice không được âm." })
  maxPrice?: number;

  @IsOptional()
  @IsEnum(AvailabilityStatus, {
    message: "Trạng thái tồn kho không hợp lệ.",
  })
  availabilityStatus?: AvailabilityStatus;

  @IsOptional()
  @IsUUID("4", { message: "vehicleApplicationId phải là UUID." })
  vehicleApplicationId?: string;

  @IsOptional()
  @IsEnum(PRODUCT_SORTS, { message: "sort không hợp lệ." })
  sort?: ProductSort;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: "page phải là số nguyên." })
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: "limit phải là số nguyên." })
  limit?: number;
}
