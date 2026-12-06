import { Transform, Type } from "class-transformer";
import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  Matches,
  MaxLength,
  MinLength,
} from "class-validator";
import { SLUG_PATTERN } from "../../common/slug.util";
import { IsOptionalNonNullable } from "../../products/dto/optional-non-nullable.decorator";
import { toQueryBoolean } from "../../categories/dto/category.dto";

// POST /api/v1/vehicles/makes body (M04-01 Step 1c, API_SPEC §11.5,
// OpenAPI createVehicleMake, M03-02 GAP-03/GAP-11 analogue). `slug` is
// optional — omitted means the server generates it from `name`
// (+ auto-suffix on collision); an explicit slug must match
// SLUG_PATTERN and collides -> 409 SLUG_DUPLICATE + suggestedSlug.
// `logoUrl` is a URL only (D-06 — no file upload in this task).
// `logoUrl: null` clears the logo. There is NO `description` field —
// the VehicleMake schema has none (unlike Brand); do not invent one.

export class CreateMakeDto {
  @IsString({ message: "Tên hãng xe phải là chuỗi." })
  @MinLength(1, { message: "Tên hãng xe không được để trống." })
  @MaxLength(255, { message: "Tên hãng xe tối đa 255 ký tự." })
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

  @IsOptionalNonNullable()
  @IsBoolean({ message: "isVisible phải là boolean." })
  isVisible?: boolean;
}

export class UpdateMakeDto {
  @IsOptionalNonNullable()
  @IsString({ message: "Tên hãng xe phải là chuỗi." })
  @MinLength(1, { message: "Tên hãng xe không được để trống." })
  @MaxLength(255, { message: "Tên hãng xe tối đa 255 ký tự." })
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

  @IsOptionalNonNullable()
  @IsBoolean({ message: "isVisible phải là boolean." })
  isVisible?: boolean;
}

export class ListAdminMakesQueryDto {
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
