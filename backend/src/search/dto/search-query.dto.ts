import { Transform, Type } from "class-transformer";
import {
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from "class-validator";
// `sort` defaults to "relevance" in the service: relevance maps to
// Meilisearch's default ranking (no sort option sent), `newest` to
// publishedAt DESC, `price_asc`/`price_desc` to price.
// Trimming happens in @Transform BEFORE MinLength/MaxLength run
// (FIX-01 — same pattern as lookup-identifier-query.dto.ts:29): a
// whitespace-only q becomes "" and fails IsNotEmpty at the DTO level,
// and " abc " validates as "abc". The service re-checks the same rules
// as a second layer (API_SPEC §10.3 — validation must never depend on
// the DTO alone).
//
// `q` is REQUIRED (no @IsOptional), 2..100 chars after trim (brief
// AC-13, API_SPEC §11.5, Q-07). `sort` defaults to "relevance" in the
// service. `page`/`limit` are only checked as integers here — the
// service clamps them (page >= 1, 1 <= limit <= 100, same rule as
// ListProductsQueryDto, API_SPEC §13).
export const SEARCH_SORTS = [
  "relevance",
  "price_asc",
  "price_desc",
  "newest",
] as const;

export type SearchSort = (typeof SEARCH_SORTS)[number];

export class SearchQueryDto {
  @IsString({ message: "q phải là chuỗi." })
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @MinLength(2, { message: "Từ khóa tìm kiếm phải có ít nhất 2 ký tự." })
  @MaxLength(100, { message: "Từ khóa tìm kiếm tối đa 100 ký tự." })
  q!: string;

  @IsOptional()
  @IsString({ message: "categorySlug phải là chuỗi." })
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  categorySlug?: string;

  @IsOptional()
  @IsString({ message: "brandSlug phải là chuỗi." })
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  brandSlug?: string;

  @IsOptional()
  @IsUUID("4", { message: "vehicleApplicationId phải là UUID." })
  vehicleApplicationId?: string;

  @IsOptional()
  @IsEnum(SEARCH_SORTS, { message: "sort không hợp lệ." })
  sort?: SearchSort;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: "page phải là số nguyên." })
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: "limit phải là số nguyên." })
  limit?: number;
}
