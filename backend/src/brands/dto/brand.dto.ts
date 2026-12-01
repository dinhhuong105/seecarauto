import { Transform, Type } from "class-transformer";
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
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
import { toQueryBoolean } from "../../categories/dto/category.dto";

// POST /api/v1/brands body (API_SPEC §11.2, OpenAPI createBrand,
// M03-02 GAP-03/GAP-06/GAP-11). `slug` is optional — omitted means the
// server generates it from `name` (+ auto-suffix on collision); an
// explicit slug must match SLUG_PATTERN and collides -> 409
// SLUG_DUPLICATE + suggestedSlug. `logoUrl` is a URL only (D-06 — no
// file upload in this task). `description: null` clears the description.

export class CreateBrandDto {
  @IsString({ message: "Tên thương hiệu phải là chuỗi." })
  @MinLength(1, { message: "Tên thương hiệu không được để trống." })
  @MaxLength(255, { message: "Tên thương hiệu tối đa 255 ký tự." })
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  name!: string;

  @IsOptionalNonNullable()
  @IsString({ message: "Slug phải là chuỗi." })
  @Matches(SLUG_PATTERN, {
    message: "Slug chỉ gồm chữ thường, số và dấu gạch ngang.",
  })
  slug?: string;

  @IsOptional()
  @IsString({ message: "logoUrl phải là chuỗi." })
  @IsUrl(
    { require_protocol: true },
    { message: "logoUrl phải là URL tuyệt đối." },
  )
  @MaxLength(1024, { message: "logoUrl tối đa 1024 ký tự." })
  logoUrl?: string | null;

  @IsOptional()
  @IsString({ message: "Mô tả phải là chuỗi." })
  description?: string | null;

  @IsOptionalNonNullable()
  @IsBoolean({ message: "isVisible phải là boolean." })
  isVisible?: boolean;
}

export class UpdateBrandDto {
  @IsOptionalNonNullable()
  @IsString({ message: "Tên thương hiệu phải là chuỗi." })
  @MinLength(1, { message: "Tên thương hiệu không được để trống." })
  @MaxLength(255, { message: "Tên thương hiệu tối đa 255 ký tự." })
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  name?: string;

  @IsOptionalNonNullable()
  @IsString({ message: "Slug phải là chuỗi." })
  @Matches(SLUG_PATTERN, {
    message: "Slug chỉ gồm chữ thường, số và dấu gạch ngang.",
  })
  slug?: string;

  @IsOptional()
  @IsString({ message: "logoUrl phải là chuỗi." })
  @IsUrl(
    { require_protocol: true },
    { message: "logoUrl phải là URL tuyệt đối." },
  )
  @MaxLength(1024, { message: "logoUrl tối đa 1024 ký tự." })
  logoUrl?: string | null;

  @IsOptional()
  @IsString({ message: "Mô tả phải là chuỗi." })
  description?: string | null;

  @IsOptionalNonNullable()
  @IsBoolean({ message: "isVisible phải là boolean." })
  isVisible?: boolean;
}

export class ListAdminBrandsQueryDto {
  @IsOptional()
  @Transform(({ value }) => toQueryBoolean(value))
  @IsBoolean({ message: "isVisible phải là true hoặc false." })
  isVisible?: boolean;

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
 * GET /brands/{slug}/products query (OpenAPI listBrandProducts):
 * exactly GET /products with brandSlug fixed (API_SPEC §11.2) —
 * the cross filter is categorySlug here; no `q` (not in the contract).
 * Validators mirror ListProductsQueryDto field for field.
 */
export class ListBrandProductsQueryDto {
  @IsOptional()
  @IsString({ message: "categorySlug phải là chuỗi." })
  categorySlug?: string;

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
