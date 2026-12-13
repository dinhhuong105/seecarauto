import { Type } from "class-transformer";
import {
  IsInt,
  IsOptional,
  IsUUID,
  Max,
  Min,
  ValidateIf,
  registerDecorator,
  type ValidationArguments,
  type ValidationOptions,
} from "class-validator";

// Vehicle-application DTOs (M04-04 Step 3, Plan Rev 03 §3.5–§3.7,
// §5.1 V-01…V-05/V-13/V-14). Absent vs explicit null is significant:
// - CREATE fitment: generationId/variantId absent OR null = no link.
// - CREATE general (D-05): generationId/variantId/year must be absent
//   or null; any non-null value is rejected by the custom validator
//   below (plain @IsOptional() would silently skip a non-null check
//   shape we must forbid — V-04).
// - PATCH (D-07): generationId/variantId null = clear the link;
//   year null reaches the SERVICE, which rejects it (V-05) — the DTO
//   must not silently drop it.

/** Rejects any non-null value (absent or explicit null pass). */
export function IsAbsentOrNull(validationOptions?: ValidationOptions) {
  return function (object: object, propertyName: string) {
    registerDecorator({
      name: "MUST_BE_ABSENT_OR_NULL",
      target: object.constructor,
      propertyName,
      options: validationOptions,
      validator: {
        validate(value: unknown) {
          return value === undefined || value === null;
        },
        defaultMessage(args: ValidationArguments) {
          return `${args.property} không được gửi giá trị cho cấu hình xe chung.`;
        },
      },
    });
  };
}

const presentNonNull =
  (field: string) =>
  (o: Record<string, unknown>): boolean =>
    o[field] !== undefined && o[field] !== null;

export class CreateApplicationDto {
  @IsUUID("4", { message: "makeId phải là UUID." })
  makeId!: string;

  @IsUUID("4", { message: "modelId phải là UUID." })
  modelId!: string;

  @ValidateIf(presentNonNull("generationId"))
  @IsUUID("4", { message: "generationId phải là UUID." })
  generationId?: string | null;

  @ValidateIf(presentNonNull("variantId"))
  @IsUUID("4", { message: "variantId phải là UUID." })
  variantId?: string | null;

  @IsInt({ message: "year phải là số nguyên." })
  @Min(1900, { message: "year tối thiểu là 1900." })
  @Max(2100, { message: "year tối đa là 2100." })
  year!: number;
}

export class CreateGeneralApplicationDto {
  @IsUUID("4", { message: "makeId phải là UUID." })
  makeId!: string;

  @IsUUID("4", { message: "modelId phải là UUID." })
  modelId!: string;

  @IsAbsentOrNull()
  generationId?: string | null;

  @IsAbsentOrNull()
  variantId?: string | null;

  @IsAbsentOrNull()
  year?: number | null;
}

export class UpdateApplicationDto {
  @ValidateIf(presentNonNull("makeId"))
  @IsUUID("4", { message: "makeId phải là UUID." })
  makeId?: string | null;

  @ValidateIf(presentNonNull("modelId"))
  @IsUUID("4", { message: "modelId phải là UUID." })
  modelId?: string | null;

  @ValidateIf(presentNonNull("generationId"))
  @IsUUID("4", { message: "generationId phải là UUID." })
  generationId?: string | null;

  @ValidateIf(presentNonNull("variantId"))
  @IsUUID("4", { message: "variantId phải là UUID." })
  variantId?: string | null;

  @ValidateIf(presentNonNull("year"))
  @IsInt({ message: "year phải là số nguyên." })
  @Min(1900, { message: "year tối thiểu là 1900." })
  @Max(2100, { message: "year tối đa là 2100." })
  year?: number | null;
}

export class ListApplicationsQueryDto {
  @IsOptional()
  @IsUUID("4", { message: "makeId phải là UUID." })
  makeId?: string;

  @IsOptional()
  @IsUUID("4", { message: "modelId phải là UUID." })
  modelId?: string;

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
