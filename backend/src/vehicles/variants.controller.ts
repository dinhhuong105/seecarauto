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
import { VariantsService } from "./variants.service";
import {
  CreateVariantDto,
  ListAdminVariantsQueryDto,
  UpdateVariantDto,
} from "./dto/variant.dto";

// Variant endpoints (M04-02 Step 1c, API_SPEC §11.5, OpenAPI
// Vehicles). Route paths per the contract: the 2 admin mutations
// live under `/api/v1/vehicles/variants` (NOT under /admin/), the
// admin list under `/api/v1/admin/vehicles/variants`, the public
// list under
// `/api/v1/vehicles/generations/{generationId}/variants`.
//
// VariantsController uses @Controller() with full method paths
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
@Controller("admin/vehicles/variants")
export class AdminVariantsController {
  constructor(private readonly variantsService: VariantsService) {}

  @Get()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermission("vehicles.view")
  @ApiBearerAuth()
  @ApiOperation({
    summary: "Danh sách phiên bản (admin, kèm phiên bản ẩn)",
  })
  @ApiResponse({ status: 200, description: "Danh sách phiên bản + meta" })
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
  async listAdminVariants(@Query() query: ListAdminVariantsQueryDto) {
    return this.variantsService.listAdminVariants(query);
  }
}

@ApiTags("Vehicles")
@Controller()
export class VariantsController {
  constructor(private readonly variantsService: VariantsService) {}

  @Post("vehicles/variants")
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermission("vehicles.create")
  @ApiBearerAuth()
  @ApiOperation({ summary: "Tạo phiên bản (admin)" })
  @ApiResponse({ status: 201, description: "Phiên bản đã tạo" })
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
  async createVariant(
    @Body() body: CreateVariantDto,
    @Req() req: RequestWithAdmin,
  ) {
    const admin = requireAdmin(req);
    const data = await this.variantsService.createVariant(admin.userId, body);
    return { data };
  }

  @Get("vehicles/generations/:generationId/variants")
  @UseGuards(PublicRateLimitGuard)
  @ApiOperation({
    summary: "Danh sách phiên bản của thế hệ (chỉ phiên bản hiển thị)",
  })
  @ApiResponse({
    status: 200,
    description: "Danh sách phiên bản (không có meta)",
  })
  @ApiResponse({
    status: 404,
    description: "Thế hệ không tồn tại hoặc đã ẩn",
  })
  @ApiResponse({ status: 429, description: "Vượt rate limit public" })
  @ApiResponse({
    status: 503,
    description: "Lỗi tạm thời (kèm header Retry-After)",
  })
  async listVariantsOfGeneration(@Param("generationId") generationId: string) {
    const data =
      await this.variantsService.listPublicVariantsOfGeneration(generationId);
    return { data };
  }

  @Patch("vehicles/variants/:variantId")
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermission("vehicles.update")
  @ApiBearerAuth()
  @ApiOperation({ summary: "Sửa phiên bản (admin, UUID trong path)" })
  @ApiResponse({ status: 200, description: "Phiên bản sau khi sửa" })
  @ApiResponse({ status: 400, description: "Input không hợp lệ" })
  @ApiResponse({ status: 401, description: "Chưa đăng nhập" })
  @ApiResponse({ status: 403, description: "Không có quyền vehicles.update" })
  @ApiResponse({ status: 404, description: "Phiên bản không tồn tại" })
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
  async updateVariant(
    @Param("variantId") variantId: string,
    @Body() body: UpdateVariantDto,
    @Req() req: RequestWithAdmin,
  ) {
    const admin = requireAdmin(req);
    const data = await this.variantsService.updateVariant(
      admin.userId,
      variantId,
      body,
    );
    return { data };
  }

  @Delete("vehicles/variants/:variantId")
  @HttpCode(204)
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermission("vehicles.delete")
  @ApiBearerAuth()
  @ApiOperation({
    summary: "Xóa phiên bản (admin, hard delete; chặn khi còn tham chiếu)",
  })
  @ApiResponse({ status: 204, description: "Đã xóa (hard delete)" })
  @ApiResponse({ status: 401, description: "Chưa đăng nhập" })
  @ApiResponse({ status: 403, description: "Không có quyền vehicles.delete" })
  @ApiResponse({ status: 404, description: "Phiên bản không tồn tại" })
  @ApiResponse({
    status: 409,
    description: "Còn cấu hình xe tham chiếu phiên bản",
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
  async deleteVariant(
    @Param("variantId") variantId: string,
    @Req() req: RequestWithAdmin,
  ): Promise<void> {
    const admin = requireAdmin(req);
    await this.variantsService.deleteVariant(admin.userId, variantId);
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
