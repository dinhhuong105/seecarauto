import { Type } from "class-transformer";
import {
  IsArray,
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  ValidateIf,
} from "class-validator";

// Fitment DTOs (M04-05 Step 3, S3-FIX-01/02). Shape checks here;
// semantic checks (500 input cap before dedupe, note trim/length,
// General confirmation against locked rows) are re-checked in the
// service — never trust the DTO alone.

const presentNonNull =
  (field: string) =>
  (o: Record<string, unknown>): boolean =>
    o[field] !== undefined && o[field] !== null;

export class AttachFitmentDto {
  @IsUUID("4", { message: "vehicleApplicationId phải là UUID." })
  vehicleApplicationId!: string;

  @ValidateIf(presentNonNull("fitmentNote"))
  @IsString({ message: "fitmentNote phải là chuỗi." })
  fitmentNote?: string | null;

  @IsOptional()
  @IsBoolean({ message: "confirmGeneral phải là boolean." })
  confirmGeneral?: boolean;
}

export class BulkAttachFitmentsDto {
  @IsArray({ message: "vehicleApplicationIds phải là mảng." })
  vehicleApplicationIds!: string[];

  @ValidateIf(presentNonNull("fitmentNote"))
  @IsString({ message: "fitmentNote phải là chuỗi." })
  fitmentNote?: string | null;

  @IsOptional()
  @IsBoolean({ message: "confirmGeneral phải là boolean." })
  confirmGeneral?: boolean;
}

export class ListFitmentsQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: "page phải là số nguyên." })
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: "limit phải là số nguyên." })
  limit?: number;
}
