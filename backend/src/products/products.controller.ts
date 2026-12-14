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
import {
  CreateProductDto,
  CreateProductIdentifierDto,
} from "./dto/create-product.dto";
import { ListAdminProductsQueryDto } from "./dto/list-admin-products-query.dto";
import { ListProductsQueryDto } from "./dto/list-products-query.dto";
import { ListApplicationProductsQueryDto } from "./dto/list-application-products-query.dto";
import { LookupIdentifierQueryDto } from "./dto/lookup-identifier-query.dto";
import { UpdateProductDto } from "./dto/update-product.dto";
import { ProductsService } from "./products.service";
import {
  PublicRateLimitGuard,
  UseRateLimitKind,
} from "./public-rate-limit.guard";

// Products endpoints (M03-01, Stage 2 B2 — API_SPEC §11.2, OpenAPI
// Products). Route paths follow the B2 order (§2A): the 5 admin
// endpoints live under `/api/v1/admin/products` (see the route-path flag
// in brief §10 — the brief §2.1 / API_SPEC / OpenAPI originally placed
// the 3 admin mutations under `/api/v1/products`; API_SPEC/OpenAPI are
// updated to the order's paths in B2). The 2 public endpoints live
// under `/api/v1/products`. M03-03 adds 2 admin identifier endpoints
// under `/api/v1/products/{productId}/identifiers` (the contract paths,
// NOT /admin — see the note on ProductsController) and the public
// lookup under `/api/v1/identifiers/lookup` (IdentifiersController).
//
// Admin handlers stack JwtAuthGuard (authentication + adminAuthed rate
// limit, 300/min/account) + PermissionsGuard (@RequirePermission with
// exactly the code the contract declares for the operation). Success
// responses follow the INT-007 envelope: { data } / { data, meta }.
// Errors follow the Error Catalog: { statusCode, message, error } (+
// retryAfter / details where specified). Public handlers use
// PublicRateLimitGuard (100/min/IP, API_SPEC §16) and no permission.

@ApiTags("Admin Products")
@Controller("admin/products")
export class AdminProductsController {
  constructor(private readonly productsService: ProductsService) {}

  @Post()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermission("products.create")
  @ApiBearerAuth()
  @ApiOperation({ summary: "Tạo sản phẩm (admin)" })
  @ApiResponse({ status: 201, description: "Sản phẩm đã tạo" })
  @ApiResponse({ status: 400, description: "Input không hợp lệ" })
  @ApiResponse({ status: 401, description: "Chưa đăng nhập" })
  @ApiResponse({ status: 403, description: "Không có quyền products.create" })
  @ApiResponse({ status: 409, description: "SKU trùng" })
  async createProduct(
    @Body() body: CreateProductDto,
    @Req() req: RequestWithAdmin,
  ) {
    const admin = requireAdmin(req);
    const { data } = await this.productsService.createProduct(
      body,
      admin.userId,
    );
    return { data };
  }

  @Get()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermission("products.view")
  @ApiBearerAuth()
  @ApiOperation({ summary: "Danh sách sản phẩm (admin, kèm DRAFT/HIDDEN)" })
  @ApiResponse({ status: 200, description: "Danh sách sản phẩm + draftCount" })
  @ApiResponse({ status: 401, description: "Chưa đăng nhập" })
  @ApiResponse({ status: 403, description: "Không có quyền products.view" })
  async listAdminProducts(@Query() query: ListAdminProductsQueryDto) {
    return this.productsService.listAdminProducts(query);
  }

  @Get(":productId")
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermission("products.view")
  @ApiBearerAuth()
  @ApiOperation({ summary: "Chi tiết sản phẩm (admin, mọi trạng thái)" })
  @ApiResponse({ status: 200, description: "Chi tiết sản phẩm" })
  @ApiResponse({ status: 400, description: "productId không phải UUID" })
  @ApiResponse({ status: 401, description: "Chưa đăng nhập" })
  @ApiResponse({ status: 403, description: "Không có quyền products.view" })
  @ApiResponse({ status: 404, description: "Sản phẩm không tồn tại" })
  async getAdminProduct(@Param("productId") productId: string) {
    const data = await this.productsService.getAdminProduct(productId);
    return { data };
  }

  @Patch(":productId")
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermission("products.update")
  @ApiBearerAuth()
  @ApiOperation({ summary: "Sửa sản phẩm (admin)" })
  @ApiResponse({ status: 200, description: "Sản phẩm sau khi sửa" })
  @ApiResponse({ status: 400, description: "Input không hợp lệ" })
  @ApiResponse({ status: 401, description: "Chưa đăng nhập" })
  @ApiResponse({ status: 403, description: "Không có quyền products.update" })
  @ApiResponse({ status: 404, description: "Sản phẩm không tồn tại" })
  async updateProduct(
    @Param("productId") productId: string,
    @Body() body: UpdateProductDto,
    @Req() req: RequestWithAdmin,
  ) {
    const admin = requireAdmin(req);
    const { data } = await this.productsService.updateProduct(
      productId,
      body,
      admin.userId,
    );
    return { data };
  }

  @Delete(":productId")
  @HttpCode(204)
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermission("products.delete")
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      "Xóa sản phẩm — soft delete (admin); chặn khi đã có trong đơn hàng",
  })
  @ApiResponse({ status: 204, description: "Đã xóa (soft delete)" })
  @ApiResponse({ status: 401, description: "Chưa đăng nhập" })
  @ApiResponse({ status: 403, description: "Không có quyền products.delete" })
  @ApiResponse({ status: 404, description: "Sản phẩm không tồn tại" })
  @ApiResponse({
    status: 409,
    description: "Sản phẩm đã có trong đơn hàng (chỉ được ẩn, không xóa)",
  })
  async deleteProduct(
    @Param("productId") productId: string,
    @Req() req: RequestWithAdmin,
  ): Promise<void> {
    const admin = requireAdmin(req);
    await this.productsService.deleteProduct(productId, admin.userId);
  }
}

@ApiTags("Products")
@Controller("products")
export class ProductsController {
  constructor(private readonly productsService: ProductsService) {}

  // M03-03: identifier admin endpoints live under /products (not
  // /admin/products) — the contract paths (API_SPEC §11.2, OpenAPI) are
  // POST /api/v1/products/{productId}/identifiers and DELETE
  // /api/v1/products/{productId}/identifiers/{identifierId}. They are
  // admin-only despite the public-looking prefix: JwtAuthGuard +
  // PermissionsGuard with products.update, exactly like the admin
  // mutations under /admin/products.
  @Post(":productId/identifiers")
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermission("products.update")
  @ApiBearerAuth()
  @ApiOperation({ summary: "Thêm mã định danh cho sản phẩm (admin)" })
  @ApiResponse({ status: 201, description: "Mã định danh đã thêm" })
  @ApiResponse({ status: 400, description: "Input không hợp lệ" })
  @ApiResponse({ status: 401, description: "Chưa đăng nhập" })
  @ApiResponse({ status: 403, description: "Không có quyền products.update" })
  @ApiResponse({ status: 404, description: "Sản phẩm không tồn tại" })
  @ApiResponse({
    status: 429,
    description: "Vượt rate limit admin (kèm header Retry-After)",
    headers: {
      "Retry-After": {
        description: "Số giây nên chờ trước khi thử lại",
        schema: { type: "string", example: "60" },
      },
    },
  })
  @ApiResponse({
    status: 503,
    description:
      "Không xác minh được quyền / lỗi tạm thời (kèm header Retry-After)",
    headers: {
      "Retry-After": {
        description: "Số giây nên chờ trước khi thử lại (mặc định 5)",
        schema: { type: "string", example: "5" },
      },
    },
  })
  async addProductIdentifier(
    @Param("productId") productId: string,
    @Body() body: CreateProductIdentifierDto,
    @Req() req: RequestWithAdmin,
  ) {
    const admin = requireAdmin(req);
    const { data } = await this.productsService.addProductIdentifier(
      productId,
      body,
      admin.userId,
    );
    return { data };
  }

  @Delete(":productId/identifiers/:identifierId")
  @HttpCode(204)
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermission("products.update")
  @ApiBearerAuth()
  @ApiOperation({ summary: "Xóa mã định danh (admin)" })
  @ApiResponse({ status: 204, description: "Đã xóa mã định danh" })
  @ApiResponse({
    status: 400,
    description: "productId hoặc identifierId không phải UUID",
  })
  @ApiResponse({ status: 401, description: "Chưa đăng nhập" })
  @ApiResponse({ status: 403, description: "Không có quyền products.update" })
  @ApiResponse({
    status: 404,
    description: "Sản phẩm hoặc mã định danh không tồn tại",
  })
  @ApiResponse({
    status: 429,
    description: "Vượt rate limit admin (kèm header Retry-After)",
    headers: {
      "Retry-After": {
        description: "Số giây nên chờ trước khi thử lại",
        schema: { type: "string", example: "60" },
      },
    },
  })
  @ApiResponse({
    status: 503,
    description:
      "Không xác minh được quyền / lỗi tạm thời (kèm header Retry-After)",
    headers: {
      "Retry-After": {
        description: "Số giây nên chờ trước khi thử lại (mặc định 5)",
        schema: { type: "string", example: "5" },
      },
    },
  })
  async deleteProductIdentifier(
    @Param("productId") productId: string,
    @Param("identifierId") identifierId: string,
    @Req() req: RequestWithAdmin,
  ): Promise<void> {
    const admin = requireAdmin(req);
    await this.productsService.deleteProductIdentifier(
      productId,
      identifierId,
      admin.userId,
    );
  }

  @Get()
  @UseGuards(PublicRateLimitGuard)
  @ApiOperation({ summary: "Danh sách sản phẩm (lọc, sắp xếp, phân trang)" })
  @ApiResponse({ status: 200, description: "Danh sách sản phẩm" })
  @ApiResponse({ status: 400, description: "Input không hợp lệ" })
  @ApiResponse({ status: 429, description: "Vượt rate limit public" })
  async listProducts(@Query() query: ListProductsQueryDto) {
    return this.productsService.listProducts(query);
  }

  @Get(":productId")
  @UseGuards(PublicRateLimitGuard)
  @ApiOperation({
    summary: "Chi tiết sản phẩm (UUID hoặc slug, chỉ PUBLISHED)",
  })
  @ApiResponse({ status: 200, description: "Chi tiết sản phẩm" })
  @ApiResponse({
    status: 404,
    description: "Sản phẩm không tồn tại, đã ẩn hoặc đã xóa",
  })
  @ApiResponse({ status: 429, description: "Vượt rate limit public" })
  async getProduct(@Param("productId") productId: string) {
    const data = await this.productsService.getProduct(productId);
    return { data };
  }
}

// M04-07: public products-by-application (OpenAPI
// listProductsByVehicleApplication, pre-declared in allowlist).
@ApiTags("Fitments")
@Controller("vehicle-applications")
export class VehicleApplicationProductsController {
  constructor(private readonly productsService: ProductsService) {}

  @Get(":applicationId/products")
  @UseGuards(PublicRateLimitGuard)
  @ApiOperation({
    summary: "Phụ tùng tương thích với một cấu hình xe (exact + General)",
  })
  @ApiResponse({ status: 200, description: "Danh sách phụ tùng tương thích" })
  @ApiResponse({ status: 400, description: "applicationId không phải UUID" })
  @ApiResponse({
    status: 404,
    description: "Cấu hình xe không tồn tại hoặc đang ẩn",
  })
  @ApiResponse({ status: 429, description: "Vượt rate limit public" })
  async listProductsByApplication(
    @Param("applicationId") applicationId: string,
    @Query() query: ListApplicationProductsQueryDto,
  ) {
    return this.productsService.listProductsByApplication(applicationId, query);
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

// M03-03: public identifier lookup (API_SPEC §11.5, OpenAPI
// lookupIdentifier, D-03). Same file as the products controllers so the
// guard-coverage glob still counts 9 controller files. The guard is
// exactly PublicRateLimitGuard with the `identifierLookup` kind
// (100/min/IP, fail-closed) — the tripwire only allows this guard
// class on public handlers.
@ApiTags("Search")
@Controller("identifiers")
export class IdentifiersController {
  constructor(private readonly productsService: ProductsService) {}

  @Get("lookup")
  @UseGuards(PublicRateLimitGuard)
  @UseRateLimitKind("identifierLookup")
  @ApiOperation({
    summary: "Tra cứu chính xác theo mã (SKU/OEM/MPN/Part Number/Alternate)",
  })
  @ApiResponse({ status: 200, description: "Sản phẩm khớp mã chính xác" })
  @ApiResponse({
    status: 400,
    description: "Thiếu type/code hoặc mã không hợp lệ",
  })
  @ApiResponse({
    status: 429,
    description:
      "Vượt rate limit tra cứu (100 lần/phút/IP, kèm header Retry-After)",
    headers: {
      "Retry-After": {
        description: "Số giây nên chờ trước khi thử lại",
        schema: { type: "string", example: "60" },
      },
    },
  })
  @ApiResponse({
    status: 503,
    description: "Dependency tạm thời không khả dụng (kèm header Retry-After)",
    headers: {
      "Retry-After": {
        description: "Số giây nên chờ trước khi thử lại (mặc định 5)",
        schema: { type: "string", example: "5" },
      },
    },
  })
  async lookupIdentifiers(@Query() query: LookupIdentifierQueryDto) {
    return this.productsService.lookupIdentifiers(query);
  }
}
