import { Controller, Get, Query, UseGuards } from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from "@nestjs/swagger";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { AuditLogsService } from "./audit-logs.service";
import { ListAuditLogsQueryDto } from "./dto/list-audit-logs-query.dto";
import { PermissionsGuard } from "./permissions.guard";
import { RequirePermission } from "./require-permission.decorator";

// GET /api/v1/audit-logs (M06-07 Step 2, Pha 1 — API_SPEC §11.6,
// OpenAPI listAuditLogs, Step 1 ACCEPTED). The 12th and last RBAC
// admin endpoint (RB-15). Read-only: no audit row is written for a
// GET (AC-04, M02-06 §2.6 precedent). Guards stack JwtAuthGuard
// (authentication + adminAuthed rate limit, 300/min/account) +
// PermissionsGuard (@RequirePermission "audit.view", exactly the code
// OpenAPI declares). Success follows the INT-007 envelope:
// { data, meta } with PaginationMeta. Errors follow the Error Catalog.
@ApiTags("RBAC")
@Controller("audit-logs")
export class AuditLogsController {
  constructor(private readonly auditLogsService: AuditLogsService) {}

  @Get()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermission("audit.view")
  @ApiBearerAuth()
  @ApiOperation({ summary: "Nhật ký audit (admin)" })
  @ApiResponse({ status: 200, description: "Nhật ký audit" })
  @ApiResponse({ status: 400, description: "Query không hợp lệ" })
  @ApiResponse({ status: 401, description: "Chưa đăng nhập" })
  @ApiResponse({ status: 403, description: "Không có quyền audit.view" })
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
  async listAuditLogs(@Query() query: ListAuditLogsQueryDto) {
    return this.auditLogsService.listAuditLogs(query);
  }
}
