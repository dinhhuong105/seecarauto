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
  Res,
  UseGuards,
} from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from "@nestjs/swagger";
import type { Request, Response } from "express";
import { JwtAuthGuard, type RequestWithAdmin } from "../auth/jwt-auth.guard";
import { PermissionsGuard } from "../rbac/permissions.guard";
import { RequirePermission } from "../rbac/require-permission.decorator";
import { PublicRateLimitGuard } from "../products/public-rate-limit.guard";
import { redirectQueryString } from "../common/redirect.util";
import { BrandsService } from "./brands.service";
import {
  CreateBrandDto,
  ListAdminBrandsQueryDto,
  ListBrandProductsQueryDto,
  UpdateBrandDto,
} from "./dto/brand.dto";

// Brands endpoints (M03-02 Step 2, API_SPEC §11.2, OpenAPI Brands).
// Route paths per the contract: the 3 admin mutations live under
// `/api/v1/brands` (NOT under /admin/), the admin list under
// `/api/v1/admin/brands`, the 3 public endpoints under `/api/v1/brands`.
// Admin handlers stack JwtAuthGuard + PermissionsGuard
// (@RequirePermission with exactly the code the contract declares).
// Public handlers use PublicRateLimitGuard (100/min/IP, API_SPEC §16)
// and no permission. A slug that moved answers 301 to the newest slug
// (GAP-04 A).

@ApiTags("Admin Brands")
@Controller("admin/brands")
export class AdminBrandsController {
  constructor(private readonly brandsService: BrandsService) {}

  @Get()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermission("brands.view")
  @ApiBearerAuth()
  @ApiOperation({
    summary: "Danh sách thương hiệu (admin, kèm thương hiệu ẩn)",
  })
  @ApiResponse({ status: 200, description: "Danh sách thương hiệu + meta" })
  @ApiResponse({ status: 401, description: "Chưa đăng nhập" })
  @ApiResponse({ status: 403, description: "Không có quyền brands.view" })
  async listAdminBrands(@Query() query: ListAdminBrandsQueryDto) {
    return this.brandsService.listAdminBrands(query);
  }
}

@ApiTags("Brands")
@Controller("brands")
export class BrandsController {
  constructor(private readonly brandsService: BrandsService) {}

  @Post()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermission("brands.create")
  @ApiBearerAuth()
  @ApiOperation({ summary: "Tạo thương hiệu (admin)" })
  @ApiResponse({ status: 201, description: "Thương hiệu đã tạo" })
  @ApiResponse({ status: 400, description: "Input không hợp lệ" })
  @ApiResponse({ status: 401, description: "Chưa đăng nhập" })
  @ApiResponse({ status: 403, description: "Không có quyền brands.create" })
  @ApiResponse({ status: 409, description: "Slug trùng (kèm suggestedSlug)" })
  async createBrand(
    @Body() body: CreateBrandDto,
    @Req() req: RequestWithAdmin,
  ) {
    const admin = requireAdmin(req);
    const data = await this.brandsService.createBrand(admin.userId, body);
    return { data };
  }

  @Get()
  @UseGuards(PublicRateLimitGuard)
  @ApiOperation({ summary: "Danh sách thương hiệu (chỉ thương hiệu hiển thị)" })
  @ApiResponse({
    status: 200,
    description: "Danh sách thương hiệu (không có meta)",
  })
  @ApiResponse({ status: 429, description: "Vượt rate limit public" })
  async listBrands() {
    const data = await this.brandsService.listPublicBrands();
    return { data };
  }

  @Get(":slug")
  @UseGuards(PublicRateLimitGuard)
  @ApiOperation({
    summary: "Chi tiết thương hiệu (slug; slug cũ redirect 301 sang slug mới)",
  })
  @ApiResponse({ status: 200, description: "Chi tiết thương hiệu" })
  @ApiResponse({
    status: 301,
    description: "Slug đã đổi — redirect tới slug mới nhất",
  })
  @ApiResponse({
    status: 404,
    description: "Thương hiệu không tồn tại hoặc đã ẩn",
  })
  @ApiResponse({ status: 429, description: "Vượt rate limit public" })
  async getBrand(
    @Param("slug") slug: string,
    @Res() res: Response,
  ): Promise<void> {
    const result = await this.brandsService.getPublicBrandBySlug(slug);
    if (result.type === "redirect") {
      res.redirect(301, `/api/v1/brands/${result.newSlug}`);
      return;
    }
    res.status(200).json({ data: result.summary });
  }

  @Get(":slug/products")
  @UseGuards(PublicRateLimitGuard)
  @ApiOperation({
    summary: "Danh sách sản phẩm của một thương hiệu (như GET /products)",
  })
  @ApiResponse({ status: 200, description: "Danh sách sản phẩm + meta" })
  @ApiResponse({
    status: 301,
    description:
      "Slug đã đổi — redirect tới slug mới nhất, giữ nguyên query string",
  })
  @ApiResponse({
    status: 404,
    description: "Thương hiệu không tồn tại hoặc đã ẩn",
  })
  @ApiResponse({ status: 429, description: "Vượt rate limit public" })
  async listBrandProducts(
    @Param("slug") slug: string,
    @Query() query: ListBrandProductsQueryDto,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const result = await this.brandsService.listPublicBrandProducts(
      slug,
      query,
    );
    if (result.type === "redirect") {
      // FIX-BE-01 (GAP-04 A): an old slug 301s to the newest slug's
      // sub-list, keeping the caller's query string verbatim.
      res.redirect(
        301,
        `/api/v1/brands/${result.newSlug}/products${redirectQueryString(req)}`,
      );
      return;
    }
    res.status(200).json(result.result);
  }

  @Patch(":slug")
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermission("brands.update")
  @ApiBearerAuth()
  @ApiOperation({ summary: "Sửa thương hiệu (admin, slug trong path)" })
  @ApiResponse({ status: 200, description: "Thương hiệu sau khi sửa" })
  @ApiResponse({ status: 400, description: "Input không hợp lệ" })
  @ApiResponse({ status: 401, description: "Chưa đăng nhập" })
  @ApiResponse({ status: 403, description: "Không có quyền brands.update" })
  @ApiResponse({ status: 404, description: "Thương hiệu không tồn tại" })
  @ApiResponse({ status: 409, description: "Slug trùng (kèm suggestedSlug)" })
  async updateBrand(
    @Param("slug") slug: string,
    @Body() body: UpdateBrandDto,
    @Req() req: RequestWithAdmin,
  ) {
    const admin = requireAdmin(req);
    const data = await this.brandsService.updateBrandBySlug(
      admin.userId,
      slug,
      body,
    );
    return { data };
  }

  @Delete(":slug")
  @HttpCode(204)
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermission("brands.delete")
  @ApiBearerAuth()
  @ApiOperation({
    summary: "Xóa thương hiệu (admin, hard delete; chặn khi còn tham chiếu)",
  })
  @ApiResponse({ status: 204, description: "Đã xóa (hard delete)" })
  @ApiResponse({ status: 401, description: "Chưa đăng nhập" })
  @ApiResponse({ status: 403, description: "Không có quyền brands.delete" })
  @ApiResponse({ status: 404, description: "Thương hiệu không tồn tại" })
  @ApiResponse({
    status: 409,
    description: "Còn sản phẩm tham chiếu thương hiệu",
  })
  async deleteBrand(
    @Param("slug") slug: string,
    @Req() req: RequestWithAdmin,
  ): Promise<void> {
    const admin = requireAdmin(req);
    await this.brandsService.deleteBrandBySlug(admin.userId, slug);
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
