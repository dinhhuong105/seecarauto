import { Transform } from "class-transformer";
import {
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  MinLength,
  registerDecorator,
  type ValidationArguments,
  type ValidationOptions,
} from "class-validator";
import { AvailabilityStatus, ProductStatus } from "@prisma/client";
import { IsOptionalNonNullable } from "./optional-non-nullable.decorator";

// PATCH /api/v1/admin/products/{productId} body (API_SPEC §11.2, OpenAPI
// updateProduct, brief §2.2). Every field is optional, but at least one
// field must be present — the service rejects an empty body with 400
// VALIDATION_ERROR (same pattern as PATCH /roles). `description: null`
// clears the description; omitting it leaves it unchanged. Renaming does
// NOT change the slug (GAP-06). Last-write-wins, no ETag at P0 (API_SPEC
// §15 — only PATCH /orders/{id}/status and PUT /roles/{id}/permissions
// require If-Match). FIX-B2-01: every optional field EXCEPT `description`
// uses `@IsOptionalNonNullable()` — an explicit `null` is rejected with
// 400 instead of slipping past `@IsOptional()` into Prisma (503).

/**
 * Rejects a field whenever it is present in the request body (any value,
 * including null). Used for `sku` on PATCH: GAP-04 — changing the SKU is
 * postponed, so sending it is a 400 VALIDATION_ERROR, never silently
 * ignored. The field MUST be declared in the DTO: the global
 * ValidationPipe has `whitelist: true`, so an undeclared `sku` would be
 * stripped silently instead of erroring. The constraint name "FORBIDDEN"
 * becomes the Error Catalog detail code via the global exceptionFactory
 * mapping (app-setup.ts).
 */
export function IsAbsent(validationOptions?: ValidationOptions) {
  return function (object: object, propertyName: string) {
    registerDecorator({
      name: "FORBIDDEN",
      target: object.constructor,
      propertyName,
      options: validationOptions,
      validator: {
        validate(value: unknown) {
          return value === undefined;
        },
        defaultMessage(args: ValidationArguments) {
          return `${args.property} không được gửi trong request này.`;
        },
      },
    });
  };
}

export class UpdateProductDto {
  @IsOptionalNonNullable()
  @IsString({ message: "Tên sản phẩm phải là chuỗi." })
  @MinLength(1, { message: "Tên sản phẩm không được để trống." })
  @MaxLength(255, { message: "Tên sản phẩm tối đa 255 ký tự." })
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  name?: string;

  @IsOptionalNonNullable()
  @IsUUID("4", { message: "categoryId phải là UUID." })
  categoryId?: string;

  @IsOptionalNonNullable()
  @IsUUID("4", { message: "brandId phải là UUID." })
  brandId?: string;

  @IsOptionalNonNullable()
  @IsInt({ message: "Giá phải là số nguyên (VND)." })
  @Min(0, { message: "Giá không được âm." })
  price?: number;

  @IsOptionalNonNullable()
  @IsEnum(AvailabilityStatus, {
    message: "Trạng thái tồn kho không hợp lệ.",
  })
  availabilityStatus?: AvailabilityStatus;

  @IsOptionalNonNullable()
  @IsEnum(ProductStatus, { message: "Trạng thái sản phẩm không hợp lệ." })
  status?: ProductStatus;

  @IsOptional()
  @IsString({ message: "Mô tả phải là chuỗi." })
  description?: string | null;

  @IsAbsent({
    message:
      "SKU không được thay đổi qua API này. Vui lòng gửi lại request mà không có trường sku.",
  })
  sku?: never;
}
