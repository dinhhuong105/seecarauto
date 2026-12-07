import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from "@nestjs/swagger";
import { JwtAuthGuard, type RequestWithAdmin } from "../auth/jwt-auth.guard";
import { PermissionsGuard } from "../rbac/permissions.guard";
import { RequirePermission } from "../rbac/require-permission.decorator";
import { PublicRateLimitGuard } from "../products/public-rate-limit.guard";
import { GenerationsService } from "./generations.service";
import {
  CreateGenerationDto,
  ListAdminGenerationsQueryDto,
  UpdateGenerationDto,
} from "./dto/generation.dto";

// Generation endpoints (M04-02 Step 1c, API_SPEC §11.5, OpenAPI
// Vehicles). Route paths per the contract: the 2 admin mutations
// live under `/api/v1/vehicles/generations` (NOT under /admin/),
// the admin list under `/api/v1/admin/vehicles/generations`, the
// public list under `/api/v1/vehicles/models/{slug}/generations`.
//
// GenerationsController uses @Controller() with full method paths
// (same reason as ModelsController — the public list lives under a
// different base path than the mutations). Admin handlers stack
// JwtAuthGuard + PermissionsGuard (@RequirePermission with exactly
// the code the contract declares). Public handlers use
// PublicRateLimitGuard (100/min/IP, API_SPEC §16) and no permission.
//
// PATCH/DELETE resolve by UUID ONLY (Q-08(a) resolve): a non-UUID
// path param is 404. Rename never changes the slug; an explicit
// new slug makes the old URL answer 404 (Q-09(a) — no redirect).

@ApiTags("Vehicles")
@Controller("admin/vehicles/generations")
export class AdminGenerationsController {
  constructor(private readonly generationsService: GenerationsService) {}

  @Get()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermission("vehicles.view")
  @ApiBearerAuth()
  @ApiOperation({
    summary: "Danh sách thế hệ (admin, kèm thế hệ ẩn)",
  })
  @ApiResponse({ status: 200, description: "Danh sách thế hệ + meta" })
  @ApiResponse({ status: 400, description: "Input không hợp lệ" })
  @ApiResponse({ status: 401, description: "Chưa đăng nhập" })
  @ApiResponse({ status: 403, description: "Không có quyền vehicles.view" })
  @ApiResponse({
    status: 429,
    description: "Vượt rate limit admin (kèm header Retry-After)",
  })
  @ApiResponse({
    status: 503,
    description:
      "Không xác minh được quyền / lỗi tạm thời (kèm header Retry-After)",
  })
  async listAdminGenerations(@Query() query: ListAdminGenerationsQueryDto) {
    return this.generationsService.listAdminGenerations(query);
  }
}

@ApiTags("Vehicles")
@Controller()
export class GenerationsController {
  constructor(private readonly generationsService: GenerationsService) {}

  @Post("vehicles/generations")
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermission("vehicles.create")
  @ApiBearerAuth()
  @ApiOperation({ summary: "Tạo thế hệ (admin)" })
  @ApiResponse({ status: 201, description: "Thế hệ đã tạo" })
  @ApiResponse({ status: 400, description: "Input không hợp lệ" })
  @ApiResponse({ status: 401, description: "Chưa đăng nhập" })
  @ApiResponse({ status: 403, description: "Không có quyền vehicles.create" })
  @ApiResponse({ status: 409, description: "Slug trùng (kèm suggestedSlug)" })
  @ApiResponse({
    status: 429,
    description: "Vượt rate limit admin (kèm header Retry-After)",
  })
  @ApiResponse({
    status: 503,
    description:
      "Không xác minh được quyền / lỗi tạm thời (kèm header Retry-After)",
  })
  async createGeneration(
    @Body() body: CreateGenerationDto,
    @Req() req: RequestWithAdmin,
  ) {
    const admin = requireAdmin(req);
    const data = await this.generationsService.createGeneration(
      admin.userId,
      body,
    );
    return { data };
  }

  @Get("vehicles/models/:slug/generations")
  @UseGuards(PublicRateLimitGuard)
  @ApiOperation({
    summary: "Danh sách thế hệ của dòng xe (chỉ thế hệ hiển thị)",
  })
  @ApiResponse({
    status: 200,
    description: "Danh sách thế hệ (không có meta)",
  })
  @ApiResponse({
    status: 404,
    description: "Dòng xe không tồn tại hoặc đã ẩn",
  })
  @ApiResponse({ status: 429, description: "Vượt rate limit public" })
  @ApiResponse({
    status: 503,
    description: "Lỗi tạm thời (kèm header Retry-After)",
  })
  async listGenerationsOfModel(@Param("slug") slug: string) {
    const data =
      await this.generationsService.listPublicGenerationsOfModel(slug);
    return { data };
  }

  @Patch("vehicles/generations/:generationId")
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermission("vehicles.update")
  @ApiBearerAuth()
  @ApiOperation({ summary: "Sửa thế hệ (admin, UUID trong path)" })
  @ApiResponse({ status: 200, description: "Thế hệ sau khi sửa" })
  @ApiResponse({ status: 400, description: "Input không hợp lệ" })
  @ApiResponse({ status: 401, description: "Chưa đăng nhập" })
  @ApiResponse({ status: 403, description: "Không có quyền vehicles.update" })
  @ApiResponse({ status: 404, description: "Thế hệ không tồn tại" })
  @ApiResponse({ status: 409, description: "Slug trùng (kèm suggestedSlug)" })
  @ApiResponse({
    status: 429,
    description: "Vượt rate limit admin (kèm header Retry-After)",
  })
  @ApiResponse({
    status: 503,
    description:
      "Không xác minh được quyền / lỗi tạm thời (kèm header Retry-After)",
  })
  async updateGeneration(
    @Param("generationId") generationId: string,
    @Body() body: UpdateGenerationDto,
    @Req() req: RequestWithAdmin,
  ) {
    const admin = requireAdmin(req);
    const data = await this.generationsService.updateGeneration(
      admin.userId,
      generationId,
      body,
    );
    return { data };
  }

  @Delete("vehicles/generations/:generationId")
  @HttpCode(204)
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermission("vehicles.delete")
  @ApiBearerAuth()
  @ApiOperation({
    summary: "Xóa thế hệ (admin, hard delete; chặn khi còn tham chiếu)",
  })
  @ApiResponse({ status: 204, description: "Đã xóa (hard delete)" })
  @ApiResponse({ status: 401, description: "Chưa đăng nhập" })
  @ApiResponse({ status: 403, description: "Không có quyền vehicles.delete" })
  @ApiResponse({ status: 404, description: "Thế hệ không tồn tại" })
  @ApiResponse({
    status: 409,
    description: "Còn phiên bản / cấu hình xe tham chiếu thế hệ",
  })
  @ApiResponse({
    status: 429,
    description: "Vượt rate limit admin (kèm header Retry-After)",
  })
  @ApiResponse({
    status: 503,
    description:
      "Không xác minh được quyền / lỗi tạm thời (kèm header Retry-After)",
  })
  async deleteGeneration(
    @Param("generationId") generationId: string,
    @Req() req: RequestWithAdmin,
  ): Promise<void> {
    const admin = requireAdmin(req);
    await this.generationsService.deleteGeneration(admin.userId, generationId);
  }
}

/** JwtAuthGuard guarantees this is set; defensive check for type safety. */
function requireAdmin(req: RequestWithAdmin) {
  const admin = req.admin;
  if (admin === undefined) {
    throw new Error("JwtAuthGuard did not attach admin");
  }
  return admin;
}
