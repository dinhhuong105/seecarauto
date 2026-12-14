import { Type } from "class-transformer";
import { IsEnum, IsInt, IsOptional, IsString } from "class-validator";
import { PRODUCT_SORTS, type ProductSort } from "./list-products-query.dto";

// GET /api/v1/vehicle-applications/{applicationId}/products (M04-07,
// PD-M07-03): category/brand/sort/pagination like the public product
// list. page/limit clamped by the service (1..100, default 1/20).
export class ListApplicationProductsQueryDto {
  @IsOptional()
  @IsString({ message: "categorySlug phải là chuỗi." })
  categorySlug?: string;

  @IsOptional()
  @IsString({ message: "brandSlug phải là chuỗi." })
  brandSlug?: string;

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
