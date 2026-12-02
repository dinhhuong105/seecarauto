import { Controller, Get, Query, UseGuards } from "@nestjs/common";
import { ApiOperation, ApiResponse, ApiTags } from "@nestjs/swagger";
import {
  PublicRateLimitGuard,
  UseRateLimitKind,
} from "../products/public-rate-limit.guard";
import { SearchQueryDto } from "./dto/search-query.dto";
import { SuggestQueryDto } from "./dto/suggest-query.dto";
import { SearchService } from "./search.service";

// Search API (M03-08, Step 2 — Stage 1 contract: OpenAPI
// searchProducts + suggestSearch). Public endpoints: no auth, no
// permission. Rate limit kind "search" — 60/min/IP, FAIL-OPEN on
// Redis failure (AC-08; intentionally different from the M03-03
// identifier lookup, which is fail-closed — do not "fix" this).
//
// @ApiResponse metadata is copied VERBATIM from openapi.yaml
// (plan §7, FIX-04): 429 carries all 4 headers (Retry-After +
// X-RateLimit-Limit/Remaining/Reset), 503 carries ONLY Retry-After
// (the 3 X-RateLimit-* headers are returned only when the request
// was actually rate-limited).
@ApiTags("Search")
@Controller("search")
export class SearchController {
  constructor(private readonly searchService: SearchService) {}

  @Get()
  @UseGuards(PublicRateLimitGuard)
  @UseRateLimitKind("search")
  @ApiOperation({
    summary: "Tìm kiếm toàn website (Meilisearch, thứ tự ưu tiên ADR-010)",
  })
  @ApiResponse({ status: 200, description: "Kết quả tìm kiếm" })
  @ApiResponse({
    status: 400,
    description: "Từ khóa quá ngắn/dài hoặc thiếu",
  })
  @ApiResponse({
    status: 429,
    description:
      "Vượt rate limit tìm kiếm (60 lần/phút/IP, kèm header Retry-After + X-RateLimit-*)",
    headers: {
      "Retry-After": {
        description: "Số giây nên chờ trước khi thử lại",
        schema: { type: "string", example: "60" },
      },
      "X-RateLimit-Limit": {
        description: "Giới hạn request/phút cho endpoint này",
        schema: { type: "string", example: "60" },
      },
      "X-RateLimit-Remaining": {
        description: "Số request còn lại trong cửa sổ hiện tại",
        schema: { type: "string", example: "59" },
      },
      "X-RateLimit-Reset": {
        description: "Thời điểm Unix (giây) khi cửa sổ giới hạn được đặt lại",
        schema: { type: "string", example: "1764662400" },
      },
    },
  })
  @ApiResponse({
    status: 503,
    description: "Meilisearch tạm thời không khả dụng (kèm header Retry-After)",
    headers: {
      "Retry-After": {
        description: "Số giây nên chờ trước khi thử lại (mặc định 5)",
        schema: { type: "string", example: "5" },
      },
    },
  })
  async searchProducts(@Query() query: SearchQueryDto) {
    return this.searchService.search(query);
  }

  @Get("suggest")
  @UseGuards(PublicRateLimitGuard)
  @UseRateLimitKind("search")
  @ApiOperation({ summary: "Gợi ý khi gõ (autocomplete, < 1s)" })
  @ApiResponse({ status: 200, description: "Tối đa 8 gợi ý" })
  @ApiResponse({
    status: 400,
    description: "Từ khóa quá ngắn/dài hoặc thiếu",
  })
  @ApiResponse({
    status: 429,
    description:
      "Vượt rate limit tìm kiếm (60 lần/phút/IP, kèm header Retry-After + X-RateLimit-*)",
    headers: {
      "Retry-After": {
        description: "Số giây nên chờ trước khi thử lại",
        schema: { type: "string", example: "60" },
      },
      "X-RateLimit-Limit": {
        description: "Giới hạn request/phút cho endpoint này",
        schema: { type: "string", example: "60" },
      },
      "X-RateLimit-Remaining": {
        description: "Số request còn lại trong cửa sổ hiện tại",
        schema: { type: "string", example: "59" },
      },
      "X-RateLimit-Reset": {
        description: "Thời điểm Unix (giây) khi cửa sổ giới hạn được đặt lại",
        schema: { type: "string", example: "1764662400" },
      },
    },
  })
  @ApiResponse({
    status: 503,
    description: "Meilisearch tạm thời không khả dụng (kèm header Retry-After)",
    headers: {
      "Retry-After": {
        description: "Số giây nên chờ trước khi thử lại (mặc định 5)",
        schema: { type: "string", example: "5" },
      },
    },
  })
  async suggestSearch(@Query() query: SuggestQueryDto) {
    return this.searchService.suggest(query);
  }
}
