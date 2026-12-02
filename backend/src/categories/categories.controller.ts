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
import { CategoriesService } from "./categories.service";
import {
  CreateCategoryDto,
  ListAdminCategoriesQueryDto,
  ListCategoryProductsQueryDto,
  UpdateCategoryDto,
} from "./dto/category.dto";

// Categories endpoints (M03-02 Step 2, API_SPEC §11.2, OpenAPI
// Categories). Route paths per the contract: the 3 admin mutations
// live under `/api/v1/categories` (NOT under /admin/), the admin list
// under `/api/v1/admin/categories`, the 3 public endpoints under
// `/api/v1/categories`. Admin handlers stack JwtAuthGuard +
// PermissionsGuard (@RequirePermission with exactly the code the
// contract declares). Public handlers use PublicRateLimitGuard
// (100/min/IP, API_SPEC §16) and no permission. A slug that moved
// answers 301 to the newest slug (GAP-04 A).

@ApiTags("Admin Categories")
@Controller("admin/categories")
export class AdminCategoriesController {
  constructor(private readonly categoriesService: CategoriesService) {}

  @Get()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermission("categories.view")
  @ApiBearerAuth()
  @ApiOperation({ summary: "Danh sách danh mục (admin, kèm danh mục ẩn)" })
  @ApiResponse({ status: 200, description: "Danh sách danh mục + meta" })
  @ApiResponse({ status: 401, description: "Chưa đăng nhập" })
  @ApiResponse({ status: 403, description: "Không có quyền categories.view" })
  async listAdminCategories(@Query() query: ListAdminCategoriesQueryDto) {
    return this.categoriesService.listAdminCategories(query);
  }
}

@ApiTags("Categories")
@Controller("categories")
export class CategoriesController {
  constructor(private readonly categoriesService: CategoriesService) {}

  @Post()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermission("categories.create")
  @ApiBearerAuth()
  @ApiOperation({ summary: "Tạo danh mục (admin)" })
  @ApiResponse({ status: 201, description: "Danh mục đã tạo" })
  @ApiResponse({ status: 400, description: "Input không hợp lệ" })
  @ApiResponse({ status: 401, description: "Chưa đăng nhập" })
  @ApiResponse({ status: 403, description: "Không có quyền categories.create" })
  @ApiResponse({ status: 409, description: "Slug trùng (kèm suggestedSlug)" })
  async createCategory(
    @Body() body: CreateCategoryDto,
    @Req() req: RequestWithAdmin,
  ) {
    const admin = requireAdmin(req);
    const data = await this.categoriesService.createCategory(
      admin.userId,
      body,
    );
    return { data };
  }

  @Get()
  @UseGuards(PublicRateLimitGuard)
  @ApiOperation({ summary: "Cây danh mục (chỉ danh mục hiển thị)" })
  @ApiResponse({ status: 200, description: "Cây danh mục (không có meta)" })
  @ApiResponse({ status: 429, description: "Vượt rate limit public" })
  async getCategoriesTree() {
    const data = await this.categoriesService.getPublicTree();
    return { data };
  }

  @Get(":slug")
  @UseGuards(PublicRateLimitGuard)
  @ApiOperation({
    summary: "Chi tiết danh mục (slug; slug cũ redirect 301 sang slug mới)",
  })
  @ApiResponse({ status: 200, description: "Chi tiết danh mục (cây con)" })
  @ApiResponse({
    status: 301,
    description: "Slug đã đổi — redirect tới slug mới nhất",
  })
  @ApiResponse({
    status: 404,
    description: "Danh mục không tồn tại hoặc đã ẩn",
  })
  @ApiResponse({ status: 429, description: "Vượt rate limit public" })
  async getCategory(
    @Param("slug") slug: string,
    @Res() res: Response,
  ): Promise<void> {
    const result = await this.categoriesService.getPublicCategoryBySlug(slug);
    if (result.type === "redirect") {
      res.redirect(301, `/api/v1/categories/${result.newSlug}`);
      return;
    }
    res.status(200).json({ data: result.tree });
  }

  @Get(":slug/products")
  @UseGuards(PublicRateLimitGuard)
  @ApiOperation({
    summary: "Danh sách sản phẩm của một danh mục (như GET /products)",
  })
  @ApiResponse({ status: 200, description: "Danh sách sản phẩm + meta" })
  @ApiResponse({
    status: 301,
    description:
      "Slug đã đổi — redirect tới slug mới nhất, giữ nguyên query string",
  })
  @ApiResponse({
    status: 404,
    description: "Danh mục không tồn tại hoặc đã ẩn",
  })
  @ApiResponse({ status: 429, description: "Vượt rate limit public" })
  async listCategoryProducts(
    @Param("slug") slug: string,
    @Query() query: ListCategoryProductsQueryDto,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const result = await this.categoriesService.listPublicCategoryProducts(
      slug,
      query,
    );
    if (result.type === "redirect") {
      // FIX-BE-01 (GAP-04 A): an old slug 301s to the newest slug's
      // sub-list, keeping the caller's query string verbatim.
      res.redirect(
        301,
        `/api/v1/categories/${result.newSlug}/products${redirectQueryString(req)}`,
      );
      return;
    }
    res.status(200).json(result.result);
  }

  @Patch(":slug")
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermission("categories.update")
  @ApiBearerAuth()
  @ApiOperation({ summary: "Sửa danh mục (admin, slug trong path)" })
  @ApiResponse({ status: 200, description: "Danh mục sau khi sửa" })
  @ApiResponse({ status: 400, description: "Input không hợp lệ" })
  @ApiResponse({ status: 401, description: "Chưa đăng nhập" })
  @ApiResponse({ status: 403, description: "Không có quyền categories.update" })
  @ApiResponse({ status: 404, description: "Danh mục không tồn tại" })
  @ApiResponse({ status: 409, description: "Slug trùng (kèm suggestedSlug)" })
  async updateCategory(
    @Param("slug") slug: string,
    @Body() body: UpdateCategoryDto,
    @Req() req: RequestWithAdmin,
  ) {
    const admin = requireAdmin(req);
    const data = await this.categoriesService.updateCategoryBySlug(
      admin.userId,
      slug,
      body,
    );
    return { data };
  }

  @Delete(":slug")
  @HttpCode(204)
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermission("categories.delete")
  @ApiBearerAuth()
  @ApiOperation({
    summary: "Xóa danh mục (admin, hard delete; chặn khi còn tham chiếu)",
  })
  @ApiResponse({ status: 204, description: "Đã xóa (hard delete)" })
  @ApiResponse({ status: 401, description: "Chưa đăng nhập" })
  @ApiResponse({ status: 403, description: "Không có quyền categories.delete" })
  @ApiResponse({ status: 404, description: "Danh mục không tồn tại" })
  @ApiResponse({
    status: 409,
    description: "Còn sản phẩm hoặc danh mục con",
  })
  async deleteCategory(
    @Param("slug") slug: string,
    @Req() req: RequestWithAdmin,
  ): Promise<void> {
    const admin = requireAdmin(req);
    await this.categoriesService.deleteCategoryBySlug(admin.userId, slug);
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
