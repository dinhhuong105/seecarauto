import {
  Body,
  CallHandler,
  Controller,
  Delete,
  ExecutionContext,
  Get,
  HttpCode,
  HttpException,
  Injectable,
  NestInterceptor,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";
import type { Observable } from "rxjs";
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
import { ApplicationsService } from "./applications.service";
import { VehiclesException } from "./vehicles.errors";
import {
  CreateApplicationDto,
  CreateGeneralApplicationDto,
  ListApplicationsQueryDto,
  UpdateApplicationDto,
} from "./dto/application.dto";

// Vehicle-application endpoints (M04-04 Step 3, Plan Rev 03 §3,
// D-03/D-04/D-05). Registered BEFORE VehiclePageController in
// VehiclesModule (R-04): GET /vehicles/applications is a literal
// segment the page controller would otherwise swallow. Admin
// mutations live under /vehicles/applications (not /admin/),
// the admin list under /admin/vehicles/applications — same shape
// as models/generations/variants.

const UUID_V4_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Wrong Content-Type on a JSON mutation -> 415 (Plan Rev 03). */
@Injectable()
export class JsonContentTypeInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = context.switchToHttp().getRequest<{
      headers: Record<string, string | undefined>;
    }>();
    const contentType = req.headers["content-type"] ?? "";
    if (!contentType.toLowerCase().startsWith("application/json")) {
      throw new HttpException(
        {
          statusCode: 415,
          error: "UNSUPPORTED_MEDIA_TYPE",
          message: "Content-Type phải là application/json.",
        },
        415,
      );
    }
    return next.handle();
  }
}

function requireUuidV4(id: string): string {
  if (!UUID_V4_RE.test(id)) {
    throw VehiclesException.validationError([
      { field: "id", code: "INVALID_FORMAT", message: "id phải là UUID." },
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

@ApiTags("Vehicles")
@Controller("admin/vehicles/applications")
export class AdminApplicationsController {
  constructor(private readonly applicationsService: ApplicationsService) {}

  @Get()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermission("vehicles.view")
  @ApiBearerAuth()
  @ApiOperation({ summary: "Danh sách cấu hình xe (admin)" })
  @ApiResponse({ status: 200, description: "Danh sách cấu hình xe + meta" })
  @ApiResponse({ status: 400, description: "Input không hợp lệ" })
  @ApiResponse({ status: 401, description: "Chưa đăng nhập" })
  @ApiResponse({ status: 403, description: "Không có quyền vehicles.view" })
  @ApiResponse({ status: 429, description: "Vượt rate limit admin" })
  @ApiResponse({ status: 503, description: "Lỗi tạm thời" })
  async listAdminApplications(@Query() query: ListApplicationsQueryDto) {
    return this.applicationsService.listAdminApplications(query);
  }
}

@ApiTags("Vehicles")
@Controller()
export class ApplicationsController {
  constructor(private readonly applicationsService: ApplicationsService) {}

  @Get("vehicles/applications")
  @UseGuards(PublicRateLimitGuard)
  @ApiOperation({ summary: "Danh sách cấu hình xe (public)" })
  @ApiResponse({ status: 200, description: "Danh sách cấu hình xe + meta" })
  @ApiResponse({ status: 400, description: "Input không hợp lệ" })
  @ApiResponse({ status: 429, description: "Vượt rate limit public" })
  @ApiResponse({ status: 503, description: "Lỗi tạm thời" })
  async listPublicApplications(@Query() query: ListApplicationsQueryDto) {
    return this.applicationsService.listPublicApplications(query);
  }

  @Get("vehicles/applications/:id")
  @UseGuards(PublicRateLimitGuard)
  @ApiOperation({ summary: "Chi tiết cấu hình xe (public)" })
  @ApiResponse({ status: 200, description: "Chi tiết cấu hình xe" })
  @ApiResponse({ status: 400, description: "id không phải UUID" })
  @ApiResponse({ status: 404, description: "Không tìm thấy cấu hình xe" })
  @ApiResponse({ status: 429, description: "Vượt rate limit public" })
  @ApiResponse({ status: 503, description: "Lỗi tạm thời" })
  async getPublicApplication(@Param("id") id: string) {
    const data = await this.applicationsService.getPublicApplication(
      requireUuidV4(id),
    );
    return { data };
  }

  @Post("vehicles/applications")
  @UseInterceptors(JsonContentTypeInterceptor)
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermission("vehicles.create")
  @ApiBearerAuth()
  @ApiOperation({ summary: "Tạo cấu hình xe theo năm (admin)" })
  @ApiResponse({ status: 201, description: "Cấu hình xe đã tạo" })
  @ApiResponse({ status: 400, description: "Input không hợp lệ" })
  @ApiResponse({ status: 401, description: "Chưa đăng nhập" })
  @ApiResponse({ status: 403, description: "Không có quyền vehicles.create" })
  @ApiResponse({ status: 409, description: "Cấu hình xe đã tồn tại" })
  @ApiResponse({ status: 429, description: "Vượt rate limit admin" })
  @ApiResponse({ status: 503, description: "Lỗi tạm thời" })
  async createApplication(
    @Body() body: CreateApplicationDto,
    @Req() req: RequestWithAdmin,
  ) {
    const admin = requireAdmin(req);
    const data = await this.applicationsService.createApplication(
      admin.userId,
      body,
    );
    return { data };
  }

  @Post("vehicles/applications/general")
  @UseInterceptors(JsonContentTypeInterceptor)
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermission("vehicles.create")
  @ApiBearerAuth()
  @ApiOperation({ summary: "Tạo cấu hình xe chung hãng + dòng (admin)" })
  @ApiResponse({ status: 201, description: "Cấu hình xe chung đã tạo" })
  @ApiResponse({ status: 400, description: "Input không hợp lệ" })
  @ApiResponse({ status: 401, description: "Chưa đăng nhập" })
  @ApiResponse({ status: 403, description: "Không có quyền vehicles.create" })
  @ApiResponse({ status: 409, description: "Cấu hình xe đã tồn tại" })
  @ApiResponse({ status: 429, description: "Vượt rate limit admin" })
  @ApiResponse({ status: 503, description: "Lỗi tạm thời" })
  async createGeneralApplication(
    @Body() body: CreateGeneralApplicationDto,
    @Req() req: RequestWithAdmin,
  ) {
    const admin = requireAdmin(req);
    const data = await this.applicationsService.createGeneralApplication(
      admin.userId,
      body,
    );
    return { data };
  }

  @Patch("vehicles/applications/:id")
  @UseInterceptors(JsonContentTypeInterceptor)
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermission("vehicles.update")
  @ApiBearerAuth()
  @ApiOperation({ summary: "Cập nhật cấu hình xe (admin)" })
  @ApiResponse({ status: 200, description: "Cấu hình xe sau cập nhật" })
  @ApiResponse({ status: 400, description: "Input không hợp lệ" })
  @ApiResponse({ status: 401, description: "Chưa đăng nhập" })
  @ApiResponse({ status: 403, description: "Không có quyền vehicles.update" })
  @ApiResponse({ status: 404, description: "Không tìm thấy cấu hình xe" })
  @ApiResponse({ status: 409, description: "Trùng cấu hình / đã thay đổi" })
  @ApiResponse({ status: 429, description: "Vượt rate limit admin" })
  @ApiResponse({ status: 503, description: "Lỗi tạm thời" })
  async updateApplication(
    @Param("id") id: string,
    @Body() body: UpdateApplicationDto,
    @Req() req: RequestWithAdmin,
  ) {
    const admin = requireAdmin(req);
    const data = await this.applicationsService.updateApplication(
      admin.userId,
      requireUuidV4(id),
      body,
    );
    return { data };
  }

  @Delete("vehicles/applications/:id")
  @HttpCode(204)
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermission("vehicles.delete")
  @ApiBearerAuth()
  @ApiOperation({ summary: "Xóa cấu hình xe (admin)" })
  @ApiResponse({ status: 204, description: "Đã xóa cấu hình xe" })
  @ApiResponse({ status: 400, description: "id không phải UUID" })
  @ApiResponse({ status: 401, description: "Chưa đăng nhập" })
  @ApiResponse({ status: 403, description: "Không có quyền vehicles.delete" })
  @ApiResponse({ status: 404, description: "Không tìm thấy cấu hình xe" })
  @ApiResponse({ status: 409, description: "Còn phụ tùng/nhật ký liên quan" })
  @ApiResponse({ status: 429, description: "Vượt rate limit admin" })
  @ApiResponse({ status: 503, description: "Lỗi tạm thời" })
  async deleteApplication(
    @Param("id") id: string,
    @Req() req: RequestWithAdmin,
  ) {
    const admin = requireAdmin(req);
    await this.applicationsService.deleteApplication(
      admin.userId,
      requireUuidV4(id),
    );
  }
}
