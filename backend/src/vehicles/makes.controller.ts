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
import { MakesService } from "./makes.service";
import {
  CreateMakeDto,
  ListAdminMakesQueryDto,
  UpdateMakeDto,
} from "./dto/make.dto";

// Makes endpoints (M04-01 Step 1c, API_SPEC §11.5, OpenAPI Vehicles).
// Route paths per the contract: the 3 admin mutations live under
// `/api/v1/vehicles/makes` (NOT under /admin/), the admin list under
// `/api/v1/admin/vehicles/makes`, the 2 public endpoints under
// `/api/v1/vehicles/makes`. Admin handlers stack JwtAuthGuard +
// PermissionsGuard (@RequirePermission with exactly the code the
// contract declares). Public handlers use PublicRateLimitGuard
// (100/min/IP, API_SPEC §16) and no permission. An old slug after a
// PATCH answers 404 (Q-04 = A — no redirect for makes, unlike
// brands/categories).

@ApiTags("Vehicles")
@Controller("admin/vehicles/makes")
export class AdminMakesController {
  constructor(private readonly makesService: MakesService) {}

  @Get()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermission("vehicles.view")
  @ApiBearerAuth()
  @ApiOperation({
    summary: "Danh sách hãng xe (admin, kèm hãng xe ẩn)",
  })
  @ApiResponse({ status: 200, description: "Danh sách hãng xe + meta" })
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
  async listAdminMakes(@Query() query: ListAdminMakesQueryDto) {
    return this.makesService.listAdminMakes(query);
  }
}

@ApiTags("Vehicles")
@Controller("vehicles/makes")
export class MakesController {
  constructor(private readonly makesService: MakesService) {}

  @Post()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermission("vehicles.create")
  @ApiBearerAuth()
  @ApiOperation({ summary: "Tạo hãng xe (admin)" })
  @ApiResponse({ status: 201, description: "Hãng xe đã tạo" })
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
  async createMake(@Body() body: CreateMakeDto, @Req() req: RequestWithAdmin) {
    const admin = requireAdmin(req);
    const data = await this.makesService.createMake(admin.userId, body);
    return { data };
  }

  @Get()
  @UseGuards(PublicRateLimitGuard)
  @ApiOperation({ summary: "Danh sách hãng xe (chỉ hãng xe hiển thị)" })
  @ApiResponse({
    status: 200,
    description: "Danh sách hãng xe (không có meta)",
  })
  @ApiResponse({ status: 429, description: "Vượt rate limit public" })
  @ApiResponse({
    status: 503,
    description: "Lỗi tạm thời (kèm header Retry-After)",
  })
  async listMakes() {
    const data = await this.makesService.listPublicMakes();
    return { data };
  }

  @Get(":slug")
  @UseGuards(PublicRateLimitGuard)
  @ApiOperation({ summary: "Chi tiết hãng xe (slug)" })
  @ApiResponse({ status: 200, description: "Chi tiết hãng xe" })
  @ApiResponse({
    status: 404,
    description: "Hãng xe không tồn tại hoặc đã ẩn",
  })
  @ApiResponse({ status: 429, description: "Vượt rate limit public" })
  @ApiResponse({
    status: 503,
    description: "Lỗi tạm thời (kèm header Retry-After)",
  })
  async getMake(@Param("slug") slug: string) {
    const data = await this.makesService.getPublicMakeBySlug(slug);
    return { data };
  }

  @Patch(":slug")
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermission("vehicles.update")
  @ApiBearerAuth()
  @ApiOperation({ summary: "Sửa hãng xe (admin, slug trong path)" })
  @ApiResponse({ status: 200, description: "Hãng xe sau khi sửa" })
  @ApiResponse({ status: 400, description: "Input không hợp lệ" })
  @ApiResponse({ status: 401, description: "Chưa đăng nhập" })
  @ApiResponse({ status: 403, description: "Không có quyền vehicles.update" })
  @ApiResponse({ status: 404, description: "Hãng xe không tồn tại" })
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
  async updateMake(
    @Param("slug") slug: string,
    @Body() body: UpdateMakeDto,
    @Req() req: RequestWithAdmin,
  ) {
    const admin = requireAdmin(req);
    const data = await this.makesService.updateMakeBySlug(
      admin.userId,
      slug,
      body,
    );
    return { data };
  }

  @Delete(":slug")
  @HttpCode(204)
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermission("vehicles.delete")
  @ApiBearerAuth()
  @ApiOperation({
    summary: "Xóa hãng xe (admin, hard delete; chặn khi còn tham chiếu)",
  })
  @ApiResponse({ status: 204, description: "Đã xóa (hard delete)" })
  @ApiResponse({ status: 401, description: "Chưa đăng nhập" })
  @ApiResponse({ status: 403, description: "Không có quyền vehicles.delete" })
  @ApiResponse({ status: 404, description: "Hãng xe không tồn tại" })
  @ApiResponse({
    status: 409,
    description: "Còn dòng xe / cấu hình xe / mã OEM tham chiếu hãng xe",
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
  async deleteMake(
    @Param("slug") slug: string,
    @Req() req: RequestWithAdmin,
  ): Promise<void> {
    const admin = requireAdmin(req);
    await this.makesService.deleteMakeBySlug(admin.userId, slug);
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
