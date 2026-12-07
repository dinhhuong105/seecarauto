import { Transform, Type } from "class-transformer";
import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from "class-validator";
import { SLUG_PATTERN } from "../../common/slug.util";
import { IsOptionalNonNullable } from "../../products/dto/optional-non-nullable.decorator";
import { toQueryBoolean } from "../../categories/dto/category.dto";

// POST /api/v1/vehicles/models body (M04-02 Step 1c, API_SPEC §11.5,
// OpenAPI createVehicleModel, M04-01 GAP-03 analogue). `slug` is
// optional — omitted means the server generates it from `name`
// (+ auto-suffix on collision, scoped to the make); an explicit slug
// must match SLUG_PATTERN and collides -> 409 SLUG_DUPLICATE +
// suggestedSlug. `makeId` must exist — missing make -> 400
// "Hãng xe không tồn tại." (plan §3.4, P-01). `isVisible` optional,
// default true (Q-02(a)).

export class CreateModelDto {
  @IsUUID("4", { message: "makeId phải là UUID." })
  makeId!: string;

  @IsString({ message: "Tên dòng xe phải là chuỗi." })
  @MinLength(1, { message: "Tên dòng xe không được để trống." })
  @MaxLength(255, { message: "Tên dòng xe tối đa 255 ký tự." })
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  name!: string;

  @IsOptionalNonNullable()
  @IsString({ message: "Slug phải là chuỗi." })
  @Matches(SLUG_PATTERN, {
    message: "Slug chỉ gồm chữ thường, số và dấu gạch ngang.",
  })
  slug?: string;

  @IsOptionalNonNullable()
  @IsBoolean({ message: "isVisible phải là boolean." })
  isVisible?: boolean;
}

export class UpdateModelDto {
  @IsOptionalNonNullable()
  @IsString({ message: "Tên dòng xe phải là chuỗi." })
  @MinLength(1, { message: "Tên dòng xe không được để trống." })
  @MaxLength(255, { message: "Tên dòng xe tối đa 255 ký tự." })
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  name?: string;

  @IsOptionalNonNullable()
  @IsString({ message: "Slug phải là chuỗi." })
  @Matches(SLUG_PATTERN, {
    message: "Slug chỉ gồm chữ thường, số và dấu gạch ngang.",
  })
  slug?: string;

  @IsOptionalNonNullable()
  @IsBoolean({ message: "isVisible phải là boolean." })
  isVisible?: boolean;
}

export class ListAdminModelsQueryDto {
  @IsOptional()
  @IsUUID("4", { message: "makeId phải là UUID." })
  makeId?: string;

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

// GET /api/v1/vehicles/{makeSlug}/{modelSlug} query (M04-02 Step 1c,
// Q-05(a)): generationId/variantId/year narrow the page; products is
// [] until fitment exists (M04-04/M04-05), so variantId has no
// observable effect yet — it is still validated as a UUID.
export class GetVehiclePageQueryDto {
  @IsOptional()
  @IsUUID("4", { message: "generationId phải là UUID." })
  generationId?: string;

  @IsOptional()
  @IsUUID("4", { message: "variantId phải là UUID." })
  variantId?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: "year phải là số nguyên." })
  @Min(1900, { message: "year tối thiểu là 1900." })
  @Max(2100, { message: "year tối đa là 2100." })
  year?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: "page phải là số nguyên." })
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: "limit phải là số nguyên." })
  limit?: number;
}
