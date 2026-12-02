import { Transform } from "class-transformer";
import { IsString, MaxLength, MinLength } from "class-validator";

// GET /api/v1/search/suggest query (M03-08, OpenAPI suggestSearch,
// brief §2.2). Same trim-first pattern as SearchQueryDto (FIX-01):
// whitespace-only q becomes "" and fails the length check; " abc "
// validates as "abc". `q` is REQUIRED, 2..50 chars after trim
// (brief AC-16, API_SPEC §11.5, Q-07).
export class SuggestQueryDto {
  @IsString({ message: "q phải là chuỗi." })
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @MinLength(2, { message: "Từ khóa gợi ý phải có ít nhất 2 ký tự." })
  @MaxLength(50, { message: "Từ khóa gợi ý tối đa 50 ký tự." })
  q!: string;
}
