import { Transform } from "class-transformer";
import { IsEnum, IsNotEmpty, IsString, MaxLength } from "class-validator";
import { IdentifierType } from "@prisma/client";

// GET /api/v1/identifiers/lookup query (API_SPEC §11.5, OpenAPI
// lookupIdentifier, M03-03 D-03). `type` is SKU or one of the 4
// identifier types; `code` is the raw code to look up (normalized by
// the service with normalizeSearchCode). Missing/invalid type or code
// -> 400 VALIDATION_ERROR via the global ValidationPipe; a code that
// normalizes to empty -> 400 INVALID_FORMAT in the service (D-02).
export type LookupIdentifierType = "SKU" | IdentifierType;

export class LookupIdentifierQueryDto {
  @IsEnum(
    [
      "SKU",
      "PART_NUMBER",
      "OEM_NUMBER",
      "MANUFACTURER_PART_NUMBER",
      "ALTERNATE_NUMBER",
    ],
    { message: "Loại mã không hợp lệ." },
  )
  type!: LookupIdentifierType;

  @IsString({ message: "Mã cần tra phải là chuỗi." })
  @IsNotEmpty({ message: "Mã cần tra là bắt buộc." })
  @MaxLength(128, { message: "Mã cần tra tối đa 128 ký tự." })
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  code!: string;
}
