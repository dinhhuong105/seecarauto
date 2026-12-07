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
import { ModelsService } from "./models.service";
import {
  CreateModelDto,
  GetVehiclePageQueryDto,
  ListAdminModelsQueryDto,
  UpdateModelDto,
} from "./dto/model.dto";

// Model endpoints (M04-02 Step 1c, API_SPEC §11.5, OpenAPI Vehicles).
// Route paths per the contract: the 3 admin mutations live under
// `/api/v1/vehicles/models` (NOT under /admin/), the admin list under
// `/api/v1/admin/vehicles/models`, the public model list under
// `/api/v1/vehicles/makes/{slug}/models`, the public detail under
// `/api/v1/vehicles/models/{slug}`, and the vehicle page under
// `/api/v1/vehicles/{makeSlug}/{modelSlug}`.
//
// Because the public handlers span three different base paths,
// ModelsController uses @Controller() with full method paths (the
// scan in guard-coverage.spec.ts joins base + method path, so the
// full paths are still classified exactly). Admin handlers stack
// JwtAuthGuard + PermissionsGuard (@RequirePermission with exactly
// the code the contract declares). Public handlers use
// PublicRateLimitGuard (100/min/IP, API_SPEC §16) and no permission.
//
// PATCH/DELETE resolve slug-or-UUID (Q-08(a) resolve — the OpenAPI
// path param is named {slug} but the service accepts a UUID there
// too). Rename never changes the slug; an explicit new slug makes
// the old URL answer 404 (Q-09(a) — no redirect).

@ApiTags("Vehicles")
@Controller("admin/vehicles/models")
export class AdminModelsController {
  constructor(private readonly modelsService: ModelsService) {}

  @Get()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermission("vehicles.view")
  @ApiBearerAuth()
  @ApiOperation({
    summary: "Danh sách dòng xe (admin, kèm dòng xe ẩn)",
  })
  @ApiResponse({ status: 200, description: "Danh sách dòng xe + meta" })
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
  async listAdminModels(@Query() query: ListAdminModelsQueryDto) {
    return this.modelsService.listAdminModels(query);
  }
}

@ApiTags("Vehicles")
@Controller()
export class ModelsController {
  constructor(private readonly modelsService: ModelsService) {}

  @Post("vehicles/models")
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermission("vehicles.create")
  @ApiBearerAuth()
  @ApiOperation({ summary: "Tạo dòng xe (admin)" })
  @ApiResponse({ status: 201, description: "Dòng xe đã tạo" })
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
  async createModel(
    @Body() body: CreateModelDto,
    @Req() req: RequestWithAdmin,
  ) {
    const admin = requireAdmin(req);
    const data = await this.modelsService.createModel(admin.userId, body);
    return { data };
  }

  @Get("vehicles/makes/:slug/models")
  @UseGuards(PublicRateLimitGuard)
  @ApiOperation({
    summary: "Danh sách dòng xe của hãng (chỉ dòng xe hiển thị)",
  })
  @ApiResponse({
    status: 200,
    description: "Danh sách dòng xe (không có meta)",
  })
  @ApiResponse({
    status: 404,
    description: "Hãng xe không tồn tại hoặc đã ẩn",
  })
  @ApiResponse({ status: 429, description: "Vượt rate limit public" })
  @ApiResponse({
    status: 503,
    description: "Lỗi tạm thời (kèm header Retry-After)",
  })
  async listModelsOfMake(@Param("slug") slug: string) {
    const data = await this.modelsService.listPublicModelsOfMake(slug);
    return { data };
  }

  @Get("vehicles/models/:slug")
  @UseGuards(PublicRateLimitGuard)
  @ApiOperation({ summary: "Chi tiết dòng xe (slug)" })
  @ApiResponse({ status: 200, description: "Chi tiết dòng xe" })
  @ApiResponse({
    status: 404,
    description: "Dòng xe không tồn tại hoặc đã ẩn",
  })
  @ApiResponse({ status: 429, description: "Vượt rate limit public" })
  @ApiResponse({
    status: 503,
    description: "Lỗi tạm thời (kèm header Retry-After)",
  })
  async getModel(@Param("slug") slug: string) {
    const data = await this.modelsService.getPublicModelBySlug(slug);
    return { data };
  }

  @Patch("vehicles/models/:slug")
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermission("vehicles.update")
  @ApiBearerAuth()
  @ApiOperation({ summary: "Sửa dòng xe (admin, slug hoặc UUID trong path)" })
  @ApiResponse({ status: 200, description: "Dòng xe sau khi sửa" })
  @ApiResponse({ status: 400, description: "Input không hợp lệ" })
  @ApiResponse({ status: 401, description: "Chưa đăng nhập" })
  @ApiResponse({ status: 403, description: "Không có quyền vehicles.update" })
  @ApiResponse({ status: 404, description: "Dòng xe không tồn tại" })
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
  async updateModel(
    @Param("slug") slug: string,
    @Body() body: UpdateModelDto,
    @Req() req: RequestWithAdmin,
  ) {
    const admin = requireAdmin(req);
    const data = await this.modelsService.updateModelBySlugOrId(
      admin.userId,
      slug,
      body,
    );
    return { data };
  }

  @Delete("vehicles/models/:slug")
  @HttpCode(204)
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermission("vehicles.delete")
  @ApiBearerAuth()
  @ApiOperation({
    summary: "Xóa dòng xe (admin, hard delete; chặn khi còn tham chiếu)",
  })
  @ApiResponse({ status: 204, description: "Đã xóa (hard delete)" })
  @ApiResponse({ status: 401, description: "Chưa đăng nhập" })
  @ApiResponse({ status: 403, description: "Không có quyền vehicles.delete" })
  @ApiResponse({ status: 404, description: "Dòng xe không tồn tại" })
  @ApiResponse({
    status: 409,
    description: "Còn thế hệ / cấu hình xe tham chiếu dòng xe",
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
  async deleteModel(
    @Param("slug") slug: string,
    @Req() req: RequestWithAdmin,
  ): Promise<void> {
    const admin = requireAdmin(req);
    await this.modelsService.deleteModelBySlugOrId(admin.userId, slug);
  }
}

/**
 * Vehicle page (GET /vehicles/{makeSlug}/{modelSlug}, Q-05(a)).
 * Registered AFTER ModelsController in VehiclesModule on purpose:
 * the `:makeSlug` param would otherwise swallow the literal
 * `models` segment (R-04) — Express matches the models routes
 * first, this controller only sees two-segment paths that are not
 * under /vehicles/models or /vehicles/generations.
 */
@ApiTags("Vehicles")
@Controller("vehicles")
export class VehiclePageController {
  constructor(private readonly modelsService: ModelsService) {}

  @Get(":makeSlug/:modelSlug")
  @UseGuards(PublicRateLimitGuard)
  @ApiOperation({ summary: "Trang xe (hãng + dòng + thế hệ + sản phẩm)" })
  @ApiResponse({
    status: 200,
    description: "Trang xe (products: [] cho tới khi có fitment)",
  })
  @ApiResponse({
    status: 404,
    description: "Hãng xe hoặc dòng xe không tồn tại hoặc đã ẩn",
  })
  @ApiResponse({ status: 429, description: "Vượt rate limit public" })
  @ApiResponse({
    status: 503,
    description: "Lỗi tạm thời (kèm header Retry-After)",
  })
  async getVehiclePage(
    @Param("makeSlug") makeSlug: string,
    @Param("modelSlug") modelSlug: string,
    @Query() query: GetVehiclePageQueryDto,
  ) {
    const page = await this.modelsService.getVehiclePage(
      makeSlug,
      modelSlug,
      query,
    );
    const { meta, ...data } = page;
    return { data, meta };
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
