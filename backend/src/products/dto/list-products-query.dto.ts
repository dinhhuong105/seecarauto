import { Type } from "class-transformer";
import {
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Min,
} from "class-validator";
import { AvailabilityStatus } from "@prisma/client";

// GET /api/v1/products query (API_SPEC §11.2, OpenAPI listProducts,
// brief §2.2). Public: only PUBLISHED, non-soft-deleted products are
// ever returned. `q` searches the product NAME only (not SKU/OEM —
// those belong to M03-08/M03-09). Non-integer values fail validation
// with 400 VALIDATION_ERROR; out-of-range page/limit are CLAMPED by the
// service (page >= 1, 1 <= limit <= 100) instead of erroring — same
// pattern as ListRolesQueryDto (API_SPEC §13).

export const PRODUCT_SORTS = [
  "newest",
  "price_asc",
  "price_desc",
  "name_asc",
] as const;

export type ProductSort = (typeof PRODUCT_SORTS)[number];

export class ListProductsQueryDto {
  @IsOptional()
  @IsString({ message: "categorySlug phải là chuỗi." })
  categorySlug?: string;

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
  @IsString({ message: "q phải là chuỗi." })
  q?: string;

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
