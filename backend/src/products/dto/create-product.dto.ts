import { Transform, Type } from "class-transformer";
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from "class-validator";
import {
  AvailabilityStatus,
  IdentifierType,
  ProductStatus,
} from "@prisma/client";
import { IsOptionalNonNullable } from "./optional-non-nullable.decorator";

// POST /api/v1/admin/products body (API_SPEC §11.2, OpenAPI createProduct,
// brief §2.2). No `slug` and no `shortDescription` in the body — the slug
// is server-generated from `name` (GAP-06) and `shortDescription` is not
// part of the P0 DTO. `price` is an integer number of VND (>= 0); a
// fractional or string price fails validation — never silently rounded
// (GAP-11/§2.3). `status` defaults to DRAFT; `publishedAt` is derived by
// the service (GAP-05). Identifiers are created atomically in the same
// transaction as the product (GAP-01); `isPrimary` follows the M03-03
// rule (at most one primary per type — the last one claiming it wins).

export class CreateProductIdentifierDto {
  @IsEnum(IdentifierType, { message: "Loại mã không hợp lệ." })
  type!: IdentifierType;

  @IsString({ message: "Giá trị mã phải là chuỗi." })
  @IsNotEmpty({ message: "Giá trị mã là bắt buộc." })
  @MaxLength(128, { message: "Giá trị mã tối đa 128 ký tự." })
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  value!: string;

  @IsOptional()
  @IsUUID("4", { message: "issuingMakeId phải là UUID." })
  issuingMakeId?: string | null;

  @IsOptional()
  @IsUUID("4", { message: "issuingBrandId phải là UUID." })
  issuingBrandId?: string | null;

  @IsOptionalNonNullable()
  @IsBoolean({ message: "isPrimary phải là boolean." })
  isPrimary?: boolean;
}

export class CreateProductDto {
  @IsString({ message: "Tên sản phẩm phải là chuỗi." })
  @IsNotEmpty({ message: "Tên sản phẩm là bắt buộc." })
  @MinLength(1, { message: "Tên sản phẩm không được để trống." })
  @MaxLength(255, { message: "Tên sản phẩm tối đa 255 ký tự." })
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  name!: string;

  @IsString({ message: "SKU phải là chuỗi." })
  @IsNotEmpty({ message: "SKU là bắt buộc." })
  @MinLength(1, { message: "SKU không được để trống." })
  @MaxLength(64, { message: "SKU tối đa 64 ký tự." })
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  sku!: string;

  @IsUUID("4", { message: "categoryId phải là UUID." })
  categoryId!: string;

  @IsUUID("4", { message: "brandId phải là UUID." })
  brandId!: string;

  @IsInt({ message: "Giá phải là số nguyên (VND)." })
  @Min(0, { message: "Giá không được âm." })
  price!: number;

  @IsEnum(AvailabilityStatus, { message: "Trạng thái tồn kho không hợp lệ." })
  availabilityStatus!: AvailabilityStatus;

  // FIX-B2-01: `status` and `identifiers` are optional but NOT nullable
  // (OpenAPI declares neither as nullable) — an explicit `null` is
  // rejected with 400. `description` stays `@IsOptional()`: OpenAPI
  // declares it `["string", "null"]`, so POST `description: null` is
  // accepted like omitting it.
  @IsOptionalNonNullable()
  @IsEnum(ProductStatus, { message: "Trạng thái sản phẩm không hợp lệ." })
  status?: ProductStatus;

  @IsOptional()
  @IsString({ message: "Mô tả phải là chuỗi." })
  description?: string | null;

  @IsOptionalNonNullable()
  @ValidateNested({ each: true })
  @Type(() => CreateProductIdentifierDto)
  identifiers?: CreateProductIdentifierDto[];
}
