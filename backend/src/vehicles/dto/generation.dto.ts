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

// POST /api/v1/vehicles/generations body (M04-02 Step 1c, API_SPEC
// §11.5, OpenAPI createVehicleGeneration). `modelId` must exist —
// missing model -> 400 "Dòng xe không tồn tại." (plan §3.4, P-01).
// `yearFrom` required, 1900–2100 (PD-06: P0 only stores the year);
// `yearTo` optional, nullable (null = still in production), 1900–
// 2100; `yearTo >= yearFrom` is checked in the service (the DB CHECK
// is only a backstop — the 400 message must be explicit, plan §3.2).

export class CreateGenerationDto {
  @IsUUID("4", { message: "modelId phải là UUID." })
  modelId!: string;

  @IsString({ message: "Tên thế hệ phải là chuỗi." })
  @MinLength(1, { message: "Tên thế hệ không được để trống." })
  @MaxLength(255, { message: "Tên thế hệ tối đa 255 ký tự." })
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  name!: string;

  @IsOptionalNonNullable()
  @IsString({ message: "Slug phải là chuỗi." })
  @Matches(SLUG_PATTERN, {
    message: "Slug chỉ gồm chữ thường, số và dấu gạch ngang.",
  })
  slug?: string;

  @IsInt({ message: "yearFrom phải là số nguyên." })
  @Min(1900, { message: "yearFrom tối thiểu là 1900." })
  @Max(2100, { message: "yearFrom tối đa là 2100." })
  yearFrom!: number;

  @IsOptional()
  @IsInt({ message: "yearTo phải là số nguyên." })
  @Min(1900, { message: "yearTo tối thiểu là 1900." })
  @Max(2100, { message: "yearTo tối đa là 2100." })
  yearTo?: number | null;

  @IsOptionalNonNullable()
  @IsBoolean({ message: "isVisible phải là boolean." })
  isVisible?: boolean;
}

export class UpdateGenerationDto {
  @IsOptionalNonNullable()
  @IsString({ message: "Tên thế hệ phải là chuỗi." })
  @MinLength(1, { message: "Tên thế hệ không được để trống." })
  @MaxLength(255, { message: "Tên thế hệ tối đa 255 ký tự." })
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  name?: string;

  @IsOptionalNonNullable()
  @IsString({ message: "Slug phải là chuỗi." })
  @Matches(SLUG_PATTERN, {
    message: "Slug chỉ gồm chữ thường, số và dấu gạch ngang.",
  })
  slug?: string;

  @IsOptionalNonNullable()
  @IsInt({ message: "yearFrom phải là số nguyên." })
  @Min(1900, { message: "yearFrom tối thiểu là 1900." })
  @Max(2100, { message: "yearFrom tối đa là 2100." })
  yearFrom?: number;

  // Explicit null clears yearTo (still in production); omitted leaves
  // it unchanged. Plain @IsOptional (not NonNullable) on purpose.
  @IsOptional()
  @IsInt({ message: "yearTo phải là số nguyên." })
  @Min(1900, { message: "yearTo tối thiểu là 1900." })
  @Max(2100, { message: "yearTo tối đa là 2100." })
  yearTo?: number | null;

  @IsOptionalNonNullable()
  @IsBoolean({ message: "isVisible phải là boolean." })
  isVisible?: boolean;
}

export class ListAdminGenerationsQueryDto {
  @IsOptional()
  @IsUUID("4", { message: "modelId phải là UUID." })
  modelId?: string;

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
