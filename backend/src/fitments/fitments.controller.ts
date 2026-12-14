import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
  UseInterceptors,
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
import { JsonContentTypeInterceptor } from "../vehicles/applications.controller";
import { FitmentsService } from "./fitments.service";
import { FitmentsException } from "./fitments.errors";
import {
  AttachFitmentDto,
  BulkAttachFitmentsDto,
  ListFitmentsQueryDto,
} from "./dto/fitment.dto";

// Fitment admin endpoints (M04-05 Step 3, S3-FIX-01). Permissions
// reuse products.view/update (PD-M05-05, catalog stays 39).

const UUID_V4_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function requireUuidV4(id: string, field: string): string {
  if (!UUID_V4_RE.test(id)) {
    throw FitmentsException.validationError([
      { field, code: "INVALID_FORMAT", message: `${field} phải là UUID.` },
    ]);
  }
  return id;
}

function requireAdmin(req: RequestWithAdmin) {
  const admin = req.admin;
  if (admin === undefined) {
    throw new Error("JwtAuthGuard did not attach admin");
  }
  return admin;
}

@ApiTags("Fitments")
@Controller("admin/products")
export class FitmentsController {
  constructor(private readonly fitmentsService: FitmentsService) {}

  @Post(":productId/fitments")
  @UseInterceptors(JsonContentTypeInterceptor)
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermission("products.update")
  @ApiBearerAuth()
  @ApiOperation({ summary: "Gắn phụ tùng với cấu hình xe (admin)" })
  @ApiResponse({ status: 201, description: "Fitment đã tạo + warnings" })
  @ApiResponse({ status: 400, description: "Input không hợp lệ" })
  @ApiResponse({ status: 401, description: "Chưa đăng nhập" })
  @ApiResponse({ status: 403, description: "Không có quyền products.update" })
  @ApiResponse({ status: 404, description: "Không tìm thấy sản phẩm" })
  @ApiResponse({ status: 409, description: "Fitment đã tồn tại" })
  @ApiResponse({ status: 429, description: "Vượt rate limit admin" })
  @ApiResponse({ status: 503, description: "Lỗi tạm thời" })
  async attachFitment(
    @Param("productId") productId: string,
    @Body() body: AttachFitmentDto,
    @Req() req: RequestWithAdmin,
  ) {
    const admin = requireAdmin(req);
    const data = await this.fitmentsService.attachFitment(
      admin.userId,
      requireUuidV4(productId, "productId"),
      body,
    );
    return { data };
  }

  @Post(":productId/fitments/bulk")
  @HttpCode(200)
  @UseInterceptors(JsonContentTypeInterceptor)
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermission("products.update")
  @ApiBearerAuth()
  @ApiOperation({ summary: "Gắn phụ tùng với nhiều cấu hình xe (admin)" })
  @ApiResponse({ status: 200, description: "Kết quả bulk attach" })
  @ApiResponse({ status: 400, description: "Input không hợp lệ" })
  @ApiResponse({ status: 401, description: "Chưa đăng nhập" })
  @ApiResponse({ status: 403, description: "Không có quyền products.update" })
  @ApiResponse({ status: 404, description: "Không tìm thấy sản phẩm" })
  @ApiResponse({ status: 429, description: "Vượt rate limit admin" })
  @ApiResponse({ status: 503, description: "Lỗi tạm thời" })
  async bulkAttachFitments(
    @Param("productId") productId: string,
    @Body() body: BulkAttachFitmentsDto,
    @Req() req: RequestWithAdmin,
  ) {
    const admin = requireAdmin(req);
    const data = await this.fitmentsService.bulkAttachFitments(
      admin.userId,
      requireUuidV4(productId, "productId"),
      body,
    );
    return { data };
  }

  @Delete(":productId/fitments/:vehicleApplicationId")
  @HttpCode(200)
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermission("products.update")
  @ApiBearerAuth()
  @ApiOperation({ summary: "Gỡ phụ tùng khỏi cấu hình xe (admin)" })
  @ApiResponse({ status: 200, description: "Đã gỡ fitment" })
  @ApiResponse({ status: 400, description: "id không phải UUID" })
  @ApiResponse({ status: 401, description: "Chưa đăng nhập" })
  @ApiResponse({ status: 403, description: "Không có quyền products.update" })
  @ApiResponse({ status: 404, description: "Không tìm thấy sản phẩm/fitment" })
  @ApiResponse({ status: 429, description: "Vượt rate limit admin" })
  @ApiResponse({ status: 503, description: "Lỗi tạm thời" })
  async detachFitment(
    @Param("productId") productId: string,
    @Param("vehicleApplicationId") vehicleApplicationId: string,
    @Req() req: RequestWithAdmin,
  ) {
    const admin = requireAdmin(req);
    const data = await this.fitmentsService.detachFitment(
      admin.userId,
      requireUuidV4(productId, "productId"),
      requireUuidV4(vehicleApplicationId, "vehicleApplicationId"),
    );
    return { data };
  }

  @Get(":productId/fitments")
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermission("products.view")
  @ApiBearerAuth()
  @ApiOperation({ summary: "Danh sách fitment của sản phẩm (admin)" })
  @ApiResponse({ status: 200, description: "Danh sách fitment + meta" })
  @ApiResponse({ status: 400, description: "Input không hợp lệ" })
  @ApiResponse({ status: 401, description: "Chưa đăng nhập" })
  @ApiResponse({ status: 403, description: "Không có quyền products.view" })
  @ApiResponse({ status: 404, description: "Không tìm thấy sản phẩm" })
  @ApiResponse({ status: 429, description: "Vượt rate limit admin" })
  @ApiResponse({ status: 503, description: "Lỗi tạm thời" })
  async listFitmentsByProduct(
    @Param("productId") productId: string,
    @Query() query: ListFitmentsQueryDto,
  ) {
    return this.fitmentsService.listFitmentsByProduct(
      requireUuidV4(productId, "productId"),
      query,
    );
  }

  @Get(":productId/fitment-change-logs")
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermission("products.view")
  @ApiBearerAuth()
  @ApiOperation({ summary: "Nhật ký thay đổi fitment của sản phẩm (admin)" })
  @ApiResponse({ status: 200, description: "Danh sách nhật ký + meta" })
  @ApiResponse({ status: 400, description: "Input không hợp lệ" })
  @ApiResponse({ status: 401, description: "Chưa đăng nhập" })
  @ApiResponse({ status: 403, description: "Không có quyền products.view" })
  @ApiResponse({ status: 404, description: "Không tìm thấy sản phẩm" })
  @ApiResponse({ status: 429, description: "Vượt rate limit admin" })
  @ApiResponse({ status: 503, description: "Lỗi tạm thời" })
  async listFitmentChangeLogs(
    @Param("productId") productId: string,
    @Query() query: ListFitmentsQueryDto,
  ) {
    return this.fitmentsService.listFitmentChangeLogs(
      requireUuidV4(productId, "productId"),
      query,
    );
  }
}

@ApiTags("Fitments")
@Controller("admin/vehicles/applications")
export class AdminApplicationFitmentsController {
  constructor(private readonly fitmentsService: FitmentsService) {}

  @Get(":applicationId/fitments")
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermission("products.view")
  @ApiBearerAuth()
  @ApiOperation({ summary: "Danh sách fitment của cấu hình xe (admin)" })
  @ApiResponse({ status: 200, description: "Danh sách fitment + meta" })
  @ApiResponse({ status: 400, description: "Input không hợp lệ" })
  @ApiResponse({ status: 401, description: "Chưa đăng nhập" })
  @ApiResponse({ status: 403, description: "Không có quyền products.view" })
  @ApiResponse({ status: 404, description: "Không tìm thấy cấu hình xe" })
  @ApiResponse({ status: 429, description: "Vượt rate limit admin" })
  @ApiResponse({ status: 503, description: "Lỗi tạm thời" })
  async listFitmentsByApplication(
    @Param("applicationId") applicationId: string,
    @Query() query: ListFitmentsQueryDto,
  ) {
    return this.fitmentsService.listFitmentsByApplication(
      requireUuidV4(applicationId, "applicationId"),
      query,
    );
  }
}
