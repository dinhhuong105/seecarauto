import { Transform, Type } from "class-transformer";
import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
} from "class-validator";
import { SLUG_PATTERN } from "../../common/slug.util";
import { IsOptionalNonNullable } from "../../products/dto/optional-non-nullable.decorator";
import { toQueryBoolean } from "../../categories/dto/category.dto";

// POST /api/v1/vehicles/variants body (M04-02 Step 1c, plan §3.2).
// `generationId` must exist — missing generation -> 400 "Thế hệ
// không tồn tại." (plan §3.4, P-01). `note` is an optional free-text
// note (schema.prisma VehicleVariant.note, plan §3.2) — it is NOT in
// the OpenAPI request bodies / VehicleVariant schema (Step 1b
// contract gap, noted in the Step 1c report for ChatGPT to rule on);
// the DTO still accepts and stores it, and the mapper returns it.
//
// `note: null` in PATCH clears the note (plain @IsOptional, not
// NonNullable, on purpose — same as yearTo on generations).

export class CreateVariantDto {
  @IsUUID("4", { message: "generationId phải là UUID." })
  generationId!: string;

  @IsString({ message: "Tên phiên bản phải là chuỗi." })
  @MinLength(1, { message: "Tên phiên bản không được để trống." })
  @MaxLength(255, { message: "Tên phiên bản tối đa 255 ký tự." })
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  name!: string;

  @IsOptionalNonNullable()
  @IsString({ message: "Slug phải là chuỗi." })
  @Matches(SLUG_PATTERN, {
    message: "Slug chỉ gồm chữ thường, số và dấu gạch ngang.",
  })
  slug?: string;

  @IsOptional()
  @IsString({ message: "note phải là chuỗi." })
  note?: string | null;

  @IsOptionalNonNullable()
  @IsBoolean({ message: "isVisible phải là boolean." })
  isVisible?: boolean;
}

export class UpdateVariantDto {
  @IsOptionalNonNullable()
  @IsString({ message: "Tên phiên bản phải là chuỗi." })
  @MinLength(1, { message: "Tên phiên bản không được để trống." })
  @MaxLength(255, { message: "Tên phiên bản tối đa 255 ký tự." })
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  name?: string;

  @IsOptionalNonNullable()
  @IsString({ message: "Slug phải là chuỗi." })
  @Matches(SLUG_PATTERN, {
    message: "Slug chỉ gồm chữ thường, số và dấu gạch ngang.",
  })
  slug?: string;

  @IsOptional()
  @IsString({ message: "note phải là chuỗi." })
  note?: string | null;

  @IsOptionalNonNullable()
  @IsBoolean({ message: "isVisible phải là boolean." })
  isVisible?: boolean;
}

export class ListAdminVariantsQueryDto {
  @IsOptional()
  @IsUUID("4", { message: "generationId phải là UUID." })
  generationId?: string;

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
