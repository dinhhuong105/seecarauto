import { Type } from "class-transformer";
import { IsEnum, IsInt, IsOptional, IsString } from "class-validator";
import { AvailabilityStatus, ProductStatus } from "@prisma/client";
import { PRODUCT_SORTS, type ProductSort } from "./list-products-query.dto";

// GET /api/v1/admin/products query (brief §2.2, GAP-03, FIX-M03-01-R02-01).
// Admin list: every non-soft-deleted product, any status. `status` absent
// means all statuses. `q` searches the product NAME only (not SKU/OEM).
// Pagination clamping follows the public list (page >= 1, 1 <= limit
// <= 100, never an error).

export class ListAdminProductsQueryDto {
  @IsOptional()
  @IsEnum(ProductStatus, { message: "Trạng thái sản phẩm không hợp lệ." })
  status?: ProductStatus;

  @IsOptional()
  @IsString({ message: "categorySlug phải là chuỗi." })
  categorySlug?: string;

  @IsOptional()
  @IsString({ message: "brandSlug phải là chuỗi." })
  brandSlug?: string;

  @IsOptional()
  @IsEnum(AvailabilityStatus, {
    message: "Trạng thái tồn kho không hợp lệ.",
  })
  availabilityStatus?: AvailabilityStatus;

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
