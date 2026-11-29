import { Controller, Get, UseGuards } from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from "@nestjs/swagger";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { PermissionsGuard } from "../rbac/permissions.guard";
import { RequirePermission } from "../rbac/require-permission.decorator";
import { PermissionsCatalogService } from "./permissions-catalog.service";

// GET /api/v1/permissions (M06-03, Pha 1 — API_SPEC §10.8/§11.6, OpenAPI
// listPermissions). The single M06-03 endpoint (RB-15): the full permission
// catalog, read-only. Guards stack JwtAuthGuard (authentication +
// adminAuthed rate limit, 300/min/account) + PermissionsGuard
// (@RequirePermission "roles.view"). Response follows the INT-007
// envelope: { data } — PermissionCatalogEntry { module, action }, no
// `granted`, no pagination, no meta; unknown DB codes are returned raw.
// No audit is written for reads (M02-06 §2.6 precedent); no cache
// invalidation on read.
@ApiTags("RBAC")
@Controller("permissions")
export class PermissionsCatalogController {
  constructor(private readonly catalogService: PermissionsCatalogService) {}

  @Get()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermission("roles.view")
  @ApiBearerAuth()
  @ApiOperation({
    summary: "Danh sách toàn bộ permission code theo module (admin)",
  })
  @ApiResponse({ status: 200, description: "Danh sách permission code" })
  @ApiResponse({ status: 401, description: "Chưa đăng nhập" })
  @ApiResponse({ status: 403, description: "Không có quyền roles.view" })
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
      "Không xác minh được quyền / không đọc được catalog (kèm header Retry-After)",
    headers: {
      "Retry-After": {
        description: "Số giây nên chờ trước khi thử lại (mặc định 5)",
        schema: { type: "string", example: "5" },
      },
    },
  })
  async listPermissions() {
    const data = await this.catalogService.listCatalog();
    return { data };
  }
}
